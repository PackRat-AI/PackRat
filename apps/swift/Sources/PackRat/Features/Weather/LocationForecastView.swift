import SwiftUI

/// One location's forecast, as its own screen.
///
/// This screen exists to give per-location actions somewhere honest to live.
/// While the location list and the forecast shared a single screen, the watch
/// toggle had to sit in a navigation bar that belonged to every saved location
/// at once — a control acting on one place, mounted on a screen showing all of
/// them. Apple's HIG is explicit that navigation bar actions must relate to the
/// content currently on screen, and the old arrangement structurally could not.
/// Here there is exactly one location on screen, so the watch toggle in the
/// navigation bar is unambiguous.
struct LocationForecastView: View {
    let location: WeatherLocation
    /// True when this screen was pushed from a search result rather than a
    /// saved card. The results behind it are what Back returns to, so loading
    /// this forecast must leave the query and its results intact.
    var openedFromSearch = false
    @Bindable var viewModel: WeatherViewModel
    @AppStorage("temperatureUnit") private var temperatureUnit: AppPreferences.TemperatureUnit = .fahrenheit
    @AppStorage("speedUnit") private var speedUnit: SpeedUnit = .mph

    private var forecast: WeatherForecastResponse? {
        // The view model holds one forecast at a time, for whichever location
        // is selected. Only trust it when it is actually this location's.
        viewModel.selectedLocation?.id == location.id ? viewModel.forecast : nil
    }

    private var activeAlerts: [WeatherAlert] {
        forecast?.alerts?.alert ?? []
    }

    private var isDay: Bool {
        (forecast?.current?.isDay ?? 1) == 1
    }

    private var timeZone: TimeZone {
        forecast?.location?.tzId.flatMap(TimeZone.init(identifier:)) ?? .current
    }

    var body: some View {
        ZStack {
            WeatherSkyGradient
                .gradient(conditionCode: forecast?.current?.condition?.code, isDay: isDay)
                .ignoresSafeArea()

            ScrollView {
                VStack(spacing: 14) {
                    hero

                    if !activeAlerts.isEmpty {
                        ForecastAlertSection(
                            alerts: activeAlerts,
                            showsWatchCallToAction: WeatherViewModel.isMonitoringEnabled
                                && !viewModel.isSelectedLocationWatched,
                            isWatched: WeatherViewModel.isMonitoringEnabled
                                && viewModel.isSelectedLocationWatched,
                            isUpdatingWatch: viewModel.isUpdatingWatchForSelectedLocation,
                            onWatch: { Task { await viewModel.toggleWatchForSelectedLocation() } }
                        )
                    }

                    if let days = forecast?.forecast?.forecastday, !days.isEmpty {
                        HourlyForecastStrip(
                            days: days,
                            timeZone: timeZone,
                            temperatureUnit: temperatureUnit,
                            summary: hourlySummary
                        )

                        DailyForecastSection(days: days, temperatureUnit: temperatureUnit)
                    }

                    if let attribution = forecast?.attribution {
                        WeatherAttributionView(attribution: attribution, onDarkBackground: true)
                    }

                    if let current = forecast?.current {
                        conditionDetailGrid(current)
                    }

                    if viewModel.isLoadingForecast && forecast == nil {
                        ProgressView()
                            .tint(.white)
                            .padding(.top, 40)
                    } else if let error = viewModel.forecastError, forecast == nil {
                        InlineErrorView(message: error)
                            .padding(.top, 20)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
                .readableWidth()
            }
        }
        .navigationTitle("")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .toolbarColorScheme(.dark, for: .navigationBar)
        #endif
        .toolbar {
            // Saving is reachable from the forecast as well as from the search
            // row: a location previewed from search is most often decided on
            // *here*, after looking at it, and going back to the results to
            // save what you are already reading is a step backwards.
            if !isSaved {
                ToolbarItem(placement: watchToolbarPlacement) {
                    Button {
                        viewModel.saveLocation(location)
                    } label: {
                        Label("Add Location", systemImage: "plus")
                    }
                    .tint(.white)
                    .accessibilityLabel("Add \(location.name) to your locations")
                    .accessibilityIdentifier("weather_add_location_button")
                }
            }

            // The per-location watch control, on the only screen where
            // "this location" is unambiguous — and only once the location is
            // saved. Watching a place absent from your list is a subscription
            // with no home, so the nav bar offers one thing at a time: add
            // first, then watch.
            if WeatherViewModel.isMonitoringEnabled && isSaved {
                ToolbarItem(placement: watchToolbarPlacement) {
                    Button {
                        UserAction.start { await viewModel.toggleWatchForSelectedLocation() }
                    } label: {
                        // A watch round-trip hits the network and can take a
                        // visible moment. Without progress the bell looks
                        // simply unresponsive, so the tap gets repeated.
                        if viewModel.isUpdatingWatchForSelectedLocation {
                            ProgressView()
                                .toolbarSpinnerSize()
                                .tint(.white)
                        } else {
                            Label(
                                viewModel.isSelectedLocationWatched ? "Watching" : "Watch Location",
                                systemImage: viewModel.isSelectedLocationWatched ? "bell.fill" : "bell"
                            )
                        }
                    }
                    .disabled(viewModel.isUpdatingWatchForSelectedLocation)
                    // Never tinted by alert state: on this screen the alert
                    // is already in front of the user, so a red bell adds
                    // alarm without adding information. The bell reports one
                    // thing — whether you are subscribed.
                    .tint(.white)
                    .accessibilityLabel(viewModel.isSelectedLocationWatched
                        ? "Stop watching this location"
                        : "Watch this location for alerts")
                    .accessibilityValue(viewModel.isUpdatingWatchForSelectedLocation ? "Updating" : "")
                    .accessibilityIdentifier("weather_watch_toggle_button")
                }
            }
        }
        .overlay(alignment: .bottom) { watchStatusToast }
        .userRefreshable { await viewModel.refresh() }
        .task {
            if viewModel.selectedLocation?.id != location.id {
                await viewModel.selectLocation(location, clearingSearch: !openedFromSearch)
            } else {
                // The Mac rebuilds this screen as it is pushed, cancelling the
                // first load after the location is already selected. Let that
                // load unwind, then load again if it left nothing behind.
                while viewModel.isLoadingForecast {
                    try? await Task.sleep(for: .milliseconds(100))
                    if Task.isCancelled { return }
                }
                if viewModel.forecast == nil, viewModel.forecastError == nil {
                    await viewModel.loadForecast(for: location)
                }
            }
            // Opening the forecast is the moment the alert has actually been
            // put in front of the user, so it stops counting as new — for the
            // red marker on the list behind, and for the next visit here.
            viewModel.markAlertsSeen(for: location.id)
        }
        .onChange(of: activeAlerts.map(\.id)) {
            viewModel.markAlertsSeen(for: location.id)
        }
        .task(id: viewModel.pendingAlertDeepLinkLocationId) {
            // Arriving here from a push tap is the whole deep link. The alert
            // section is already on this screen, so opening a sheet over it
            // showed the same hazard twice and made the forecast the user was
            // sent to something they had to dismiss their way into.
            guard viewModel.pendingAlertDeepLinkLocationId == location.id else { return }
            viewModel.pendingAlertDeepLinkLocationId = nil
        }
        .animation(.spring(duration: 0.3), value: viewModel.watchStatusMessage)
        .notificationsOffAlert(isPresented: $viewModel.showingNotificationsOff, message: "Turn them on in Settings to get weather alerts for the places you watch.")
    }

    private var isSaved: Bool {
        viewModel.savedLocations.contains { $0.id == location.id }
    }

    /// Confirms a watch/unwatch in words. Mirrors the pack detail toast so the
    /// two read as the same affordance.
    @ViewBuilder
    private var watchStatusToast: some View {
        if let message = viewModel.watchStatusMessage {
            Text(message)
                .font(.callout.weight(.medium))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.regularMaterial, in: Capsule())
                .shadow(radius: 8, y: 2)
                .padding(.horizontal, 24)
                .padding(.bottom, 24)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .accessibilityIdentifier("weather_watch_status_toast")
                .task(id: message) {
                    // Bail on cancellation rather than swallowing it: a
                    // replacing message cancels this task, and clearing then
                    // would cut the new message short.
                    do {
                        try await Task.sleep(for: .seconds(2.5))
                    } catch {
                        return
                    }
                    if viewModel.watchStatusMessage == message {
                        withAnimation { viewModel.watchStatusMessage = nil }
                    }
                }
        }
    }

    private var watchToolbarPlacement: ToolbarItemPlacement {
        #if os(iOS)
        .topBarTrailing
        #else
        .primaryAction
        #endif
    }

    // MARK: - Hero

    private var hero: some View {
        VStack(spacing: 2) {
            Text(forecast?.location?.name ?? location.name)
                .font(.system(size: 34, weight: .regular))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)

            Text(WeatherTemperatureDisplay.degrees(
                celsius: forecast?.current?.tempC,
                fahrenheit: forecast?.current?.tempF,
                unit: temperatureUnit
            ))
            .font(.system(size: 96, weight: .thin))
            .foregroundStyle(.white)
            .accessibilityIdentifier("weather_current_temperature")

            if let condition = forecast?.current?.condition?.text {
                Text(condition)
                    .font(.title3)
                    .foregroundStyle(.white.opacity(0.8))
            }

            if let today = forecast?.forecast?.forecastday?.first?.day {
                Text("H:\(formatted(today.maxtempC, today.maxtempF))  L:\(formatted(today.mintempC, today.mintempF))")
                    .font(.title3)
                    .foregroundStyle(.white.opacity(0.8))
            }
        }
        .padding(.top, 8)
        .padding(.bottom, 16)
        .accessibilityIdentifier("weather_current_card")
    }

    private func formatted(_ celsius: Double?, _ fahrenheit: Double?) -> String {
        WeatherTemperatureDisplay.degrees(celsius: celsius, fahrenheit: fahrenheit, unit: temperatureUnit)
    }

    /// The narrative line Apple shows above the hourly strip. WeatherAPI has no
    /// equivalent field, so it is composed from what today's forecast actually
    /// says rather than invented.
    private var hourlySummary: String? {
        guard let today = forecast?.forecast?.forecastday?.first?.day else { return nil }
        var parts: [String] = []
        if let condition = today.condition?.text {
            parts.append("\(condition) conditions expected today.")
        }
        if let rain = today.dailyChanceOfRain, rain >= 30 {
            parts.append("There is a \(rain)% chance of precipitation.")
        }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    // MARK: - Condition details

    private func conditionDetailGrid(_ current: WeatherCurrent) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], spacing: 14) {
            detailTile("FEELS LIKE", systemImage: "thermometer.medium", value: WeatherTemperatureDisplay.degrees(
                celsius: current.feelslikeC,
                fahrenheit: current.feelslikeF,
                unit: temperatureUnit
            ))
            .accessibilityIdentifier("weather_feels_like_temperature")

            detailTile("HUMIDITY", systemImage: "humidity", value: "\(current.humidity ?? 0)%")
            detailTile("WIND", systemImage: "wind", value: windDisplay(mph: current.windMph ?? 0))
            detailTile("UV INDEX", systemImage: "sun.max", value: String(format: "%.0f", current.uv ?? 0))
        }
    }

    private func detailTile(_ label: String, systemImage: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(label, systemImage: systemImage)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white.opacity(0.7))
            Text(value)
                .font(.system(size: 30, weight: .light))
                .foregroundStyle(.white)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .frame(height: 96)
        .padding(14)
        .weatherGlassCard()
    }

    /// Renders an API wind value (always mph) in the user's preferred unit.
    private func windDisplay(mph: Double) -> String {
        speedUnit == .kmh ? "\(Int((mph * 1.609344).rounded())) km/h" : "\(Int(mph.rounded())) mph"
    }
}
