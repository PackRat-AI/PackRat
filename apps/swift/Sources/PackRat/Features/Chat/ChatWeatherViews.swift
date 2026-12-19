import SwiftUI

// Result cards for the chat's two weather tools. Both follow the units chosen
// in Settings rather than the units the server answered in.

/// The temperature and wind units the weather cards show.
struct ChatWeatherUnits {
    var temperatureUnit: AppPreferences.TemperatureUnit
    var speed: SpeedUnit

    func temperature(fahrenheit: Double) -> String {
        switch temperatureUnit {
        case .fahrenheit: return "\(Int(fahrenheit.rounded()))°"
        case .celsius: return "\(Int(((fahrenheit - 32) * 5 / 9).rounded()))°"
        }
    }

    func temperature(fahrenheit: Double, celsius: Double) -> String {
        switch temperatureUnit {
        case .fahrenheit: return "\(Int(fahrenheit.rounded()))°"
        case .celsius: return "\(Int(celsius.rounded()))°"
        }
    }

    func wind(mph: Double) -> String {
        speed.displayWindSpeed(mph / 0.621371)
    }
}

/// An SF Symbol for a free-text condition such as "Patchy light rain".
enum ChatWeatherSymbol {
    static func symbol(for condition: String) -> String {
        let text = condition.lowercased()
        if text.contains("thunder") { return "cloud.bolt.rain" }
        if text.contains("snow") || text.contains("sleet") || text.contains("blizzard")
            || text.contains("ice") { return "cloud.snow" }
        if text.contains("rain") || text.contains("drizzle") || text.contains("shower") {
            return "cloud.rain"
        }
        if text.contains("fog") || text.contains("mist") || text.contains("haze")
            || text.contains("smoke") { return "cloud.fog" }
        if text.contains("partly") || text.contains("partially") { return "cloud.sun" }
        if text.contains("cloud") || text.contains("overcast") { return "cloud" }
        if text.contains("clear") || text.contains("sun") { return "sun.max" }
        if text.contains("wind") { return "wind" }
        return "cloud.sun"
    }
}

// MARK: - Weather now

/// `getWeatherForLocation`: `{ success, data: { name, temperature (°F), condition, details: { humidity, windSpeed (mph) } } }`.
struct ChatWeatherNowView: View {
    let data: Data
    @AppStorage("temperatureUnit") private var temperatureUnit: AppPreferences.TemperatureUnit = .fahrenheit
    @AppStorage("speedUnit") private var speedUnit: SpeedUnit = .mph

    struct Output: Decodable {
        let success: Bool?
        let data: Now?

        struct Now: Decodable {
            let name: String?
            let temperature: Double?
            let condition: String?
            let details: Details?
        }

        struct Details: Decodable {
            let humidity: Double?
            let windSpeed: Double?
        }
    }

    var body: some View {
        if let output = try? JSONDecoder().decode(Output.self, from: data),
           output.success == true, let now = output.data, let temperature = now.temperature {
            let units = ChatWeatherUnits(temperatureUnit: temperatureUnit, speed: speedUnit)
            VStack(alignment: .leading, spacing: 8) {
                if let name = now.name, !name.isEmpty {
                    Text(name).font(.subheadline.bold())
                }
                HStack(alignment: .center, spacing: 14) {
                    Image(systemName: ChatWeatherSymbol.symbol(for: now.condition ?? ""))
                        .symbolRenderingMode(.multicolor)
                        .font(.title)
                        .accessibilityHidden(true)
                    Text(units.temperature(fahrenheit: temperature))
                        .font(.title.bold())
                        .monospacedDigit()
                    VStack(alignment: .leading, spacing: 3) {
                        if let condition = now.condition, !condition.isEmpty {
                            Text(condition).font(.subheadline)
                        }
                        HStack(spacing: 10) {
                            if let humidity = now.details?.humidity {
                                Label("\(Int(humidity.rounded()))%", systemImage: "humidity")
                            }
                            if let wind = now.details?.windSpeed {
                                Label(units.wind(mph: wind), systemImage: "wind")
                            }
                        }
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.top, 4)
            .accessibilityElement(children: .combine)
        } else {
            GenericToolView(data: data)
        }
    }
}

// MARK: - Forecast

/// `getWeatherForecast`: `{ success, data: { location: { name, region, country }, days: [...] } }`.
struct ChatForecastView: View {
    let data: Data
    @AppStorage("temperatureUnit") private var temperatureUnit: AppPreferences.TemperatureUnit = .fahrenheit
    @AppStorage("speedUnit") private var speedUnit: SpeedUnit = .mph

    struct Output: Decodable {
        let success: Bool?
        let data: Forecast?

        struct Forecast: Decodable {
            let location: Location?
            let days: [Day]
        }

        struct Location: Decodable {
            let name: String?
            let region: String?
            let country: String?
        }

        struct Day: Decodable, Identifiable {
            var id: String { date }
            let date: String
            let condition: String
            let highF: Double
            let lowF: Double
            let highC: Double
            let lowC: Double
            let chanceOfRain: Double
            let chanceOfSnow: Double
            let precipIn: Double
            let precipMm: Double
            let maxWindMph: Double
        }
    }

    var body: some View {
        if let output = try? JSONDecoder().decode(Output.self, from: data),
           output.success == true, let forecast = output.data, !forecast.days.isEmpty {
            let units = ChatWeatherUnits(temperatureUnit: temperatureUnit, speed: speedUnit)
            VStack(alignment: .leading, spacing: 8) {
                if let title = Self.placeName(forecast.location) {
                    Text(title).font(.subheadline.bold())
                }
                VStack(spacing: 0) {
                    ForEach(forecast.days) { day in
                        dayRow(day, units: units)
                        if day.id != forecast.days.last?.id {
                            Divider()
                        }
                    }
                }
            }
            .padding(.top, 4)
        } else {
            GenericToolView(data: data)
        }
    }

    private func dayRow(_ day: Output.Day, units: ChatWeatherUnits) -> some View {
        let precipChance = max(day.chanceOfRain, day.chanceOfSnow)
        return HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(Self.dayLabel(day.date))
                    .font(.subheadline)
                Label(units.wind(mph: day.maxWindMph), systemImage: "wind")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .labelStyle(.titleAndIcon)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: ChatWeatherSymbol.symbol(for: day.condition))
                .symbolRenderingMode(.multicolor)
                .frame(width: 24)
                .accessibilityLabel(day.condition)
            if precipChance > 0 {
                Text("\(Int(precipChance))%")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.blue)
                    .monospacedDigit()
                    .accessibilityLabel("\(Int(precipChance)) percent chance of \(day.chanceOfSnow > day.chanceOfRain ? "snow" : "rain")")
            }
            Text(units.temperature(fahrenheit: day.lowF, celsius: day.lowC))
                .foregroundStyle(.secondary)
                .monospacedDigit()
                .frame(width: 36, alignment: .trailing)
                .accessibilityLabel("Low \(units.temperature(fahrenheit: day.lowF, celsius: day.lowC))")
            Text(units.temperature(fahrenheit: day.highF, celsius: day.highC))
                .fontWeight(.semibold)
                .monospacedDigit()
                .frame(width: 36, alignment: .trailing)
                .accessibilityLabel("High \(units.temperature(fahrenheit: day.highF, celsius: day.highC))")
        }
        .font(.subheadline)
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }

    static func placeName(_ location: Output.Location?) -> String? {
        guard let name = location?.name, !name.isEmpty else { return nil }
        if let region = location?.region, !region.isEmpty, region != name {
            return "\(name), \(region)"
        }
        return name
    }

    /// "Today", "Tomorrow", then the weekday and day of the month.
    static func dayLabel(_ isoDate: String, now: Date = .now, calendar: Calendar = .current) -> String {
        guard let date = try? Date(isoDate, strategy: .iso8601.year().month().day()) else { return isoDate }
        // The ISO parse lands on midnight UTC; read the day in UTC so it never slips a day.
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        let parts = utc.dateComponents([.year, .month, .day], from: date)
        // Rebuild with a Gregorian calendar in the user's zone; the components are Gregorian.
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        guard let local = gregorian.date(from: parts) else { return isoDate }
        if calendar.isDate(local, inSameDayAs: now) { return "Today" }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now),
           calendar.isDate(local, inSameDayAs: tomorrow) { return "Tomorrow" }
        return local.formatted(.dateTime.weekday(.abbreviated).day())
    }
}
