import SwiftUI

/// Chooses the place the assistant grounds its answers in: the device's current
/// location, one of the places saved in Weather, or any place found by search.
struct ChatLocationPicker: View {
    let selected: ChatLocation?
    let savedLocations: [WeatherLocation]
    let onSelect: (ChatLocation?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var results: [WeatherLocation] = []
    @State private var isSearching = false
    @State private var isLocating = false
    @State private var locateError: String?
    @State private var locationProvider = ChatCurrentLocationProvider()

    private let weatherService: any WeatherServicing = WeatherService.shared

    var body: some View {
        NavigationStack {
            List {
                if query.trimmingCharacters(in: .whitespaces).count >= 2 {
                    searchResultsSection
                } else {
                    currentLocationSection
                    if !savedLocations.isEmpty {
                        Section("Saved Places") {
                            ForEach(savedLocations) { place in
                                row(for: ChatLocation(place), systemImage: "mappin.and.ellipse")
                            }
                        }
                    }
                    if selected != nil {
                        Section {
                            Button("Remove Location", systemImage: "location.slash", role: .destructive) {
                                choose(nil)
                            }
                            .accessibilityIdentifier("chat_location_remove")
                        }
                    }
                }
            }
            .macReadableList()
            .navigationTitle("Location")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .searchable(text: $query, prompt: "Search for a place")
            .task(id: query) { await search() }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    // MARK: - Sections

    private var currentLocationSection: some View {
        Section {
            Button {
                Task { await useCurrentLocation() }
            } label: {
                HStack {
                    Label("Current Location", systemImage: "location.fill")
                    Spacer()
                    if isLocating {
                        ProgressView()
                    } else if selected?.source == .current {
                        selectedCheckmark
                    }
                }
                .contentShape(Rectangle())
            }
            .disabled(isLocating)
            .accessibilityIdentifier("chat_location_current")
        } footer: {
            if let locateError {
                Text(locateError)
            } else {
                Text("The assistant uses this place for weather, trails and nearby suggestions.")
            }
        }
    }

    @ViewBuilder
    private var searchResultsSection: some View {
        if isSearching && results.isEmpty {
            HStack {
                Spacer()
                ProgressView()
                Spacer()
            }
            .listRowBackground(Color.clear)
        } else if results.isEmpty {
            ContentUnavailableView.search(text: query)
        } else {
            Section {
                ForEach(results) { place in
                    row(for: ChatLocation(place), systemImage: "mappin")
                }
            }
        }
    }

    private func row(for location: ChatLocation, systemImage: String) -> some View {
        Button {
            choose(location)
        } label: {
            HStack {
                Label(location.name, systemImage: systemImage)
                    .foregroundStyle(.primary)
                Spacer()
                if selected?.source == .saved, selected?.name == location.name {
                    selectedCheckmark
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var selectedCheckmark: some View {
        Image(systemName: "checkmark")
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.accentColor)
            .accessibilityLabel("Selected")
    }

    // MARK: - Actions

    private func choose(_ location: ChatLocation?) {
        onSelect(location)
        dismiss()
    }

    private func useCurrentLocation() async {
        locateError = nil
        isLocating = true
        defer { isLocating = false }
        do {
            choose(try await locationProvider.currentLocation())
        } catch {
            locateError = error.localizedDescription
        }
    }

    private func search() async {
        let trimmed = query.trimmingCharacters(in: .whitespaces)
        guard trimmed.count >= 2 else {
            results = []
            return
        }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        isSearching = true
        defer { isSearching = false }
        let found = (try? await weatherService.searchLocations(query: trimmed)) ?? []
        guard !Task.isCancelled else { return }
        results = found
    }
}
