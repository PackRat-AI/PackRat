import PhotosUI
import SwiftData
import SwiftUI

/// The offline identification screen.
///
/// Unlike the online-only `WildlifeView` it replaces, this one is not
/// auth-gated: identification runs on the device against a bundled pack, and
/// the history is the user's own data held where they are. There is nothing
/// here that needs an account, so requiring one would be asking for a sign-in
/// to use a phone's own camera.
struct OfflineWildlifeView: View {
    @Environment(\.modelContext) private var modelContext
    @State private var viewModel = OfflineWildlifeViewModel()
    @State private var photoItem: PhotosPickerItem?
    @State private var isShowingCamera = false
    @State private var showingFileImporter = false
    @State private var isShowingHistory = false

    var body: some View {
        content
            .navigationTitle("Wildlife ID")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        isShowingHistory = true
                    } label: {
                        Label("Sightings", systemImage: "clock.arrow.circlepath")
                    }
                }
            }
            .navigationDestination(isPresented: $isShowingHistory) {
                IdentificationHistoryView()
            }
            .task { viewModel.prepare() }
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                Task {
                    if let data = try? await item.loadTransferable(type: Data.self) {
                        await viewModel.identify(imageData: data)
                    }
                    photoItem = nil
                }
            }
            #if os(macOS)
            .finderPhotoImport(isPresented: $showingFileImporter) { datas in
                guard let data = datas.first else { return }
                Task { await viewModel.identify(imageData: data) }
            }
            #endif
            #if os(iOS)
            .fullScreenCover(isPresented: $isShowingCamera) {
                WildlifeCameraView(
                    onCapture: { data in
                        isShowingCamera = false
                        Task { await viewModel.identify(imageData: data) }
                    },
                    onCancel: { isShowingCamera = false }
                )
                .ignoresSafeArea()
            }
            #endif
            .alert("Error", isPresented: Binding(
                get: { viewModel.errorMessage != nil },
                set: { if !$0 { viewModel.errorMessage = nil } }
            )) {
                Button("OK") { viewModel.errorMessage = nil }
            } message: {
                Text(viewModel.errorMessage ?? "")
            }
    }

    @ViewBuilder
    private var content: some View {
        switch viewModel.state {
        case .idle:
            emptyState
        case .identifying:
            ProgressView("Identifying…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .results(let results):
            resultsList(results)
        case .noConfidentMatch:
            UnavailableStateView(
                title: "No confident match",
                subtitle: "The photo may need another angle or a closer shot. Or this species may not be supported yet.",
                systemImage: "questionmark.circle"
            ) {
                captureButtons
            }
        case .outsideLoadedPacks:
            // A different and more useful message than "no match": it tells
            // the user there is something they can do about it.
            UnavailableStateView(
                title: "Not in your species packs",
                subtitle: "This looks like it is outside the region your downloaded packs cover. Download the pack for where you are to identify it.",
                systemImage: "arrow.down.circle"
            ) {
                captureButtons
            }
        case .modelUnavailable:
            UnavailableStateView(
                title: "Recogniser not installed",
                subtitle: "The on-device species recogniser has not been installed on this device yet. Identification is unavailable until it is.",
                systemImage: "cpu"
            )
        }
    }

    #if os(macOS)
    private static let captureHint = "Choose a photo of a plant or animal."
    #else
    private static let captureHint = "Point your camera at a plant or animal."
    #endif

    private var emptyState: some View {
        UnavailableStateView(
            title: "Identify wildlife",
            subtitle: "\(Self.captureHint) Recognition happens on this device, so it works with no signal.\n\n\(viewModel.coverageSummary)",
            systemImage: "camera.viewfinder"
        ) {
            captureButtons
        }
    }

    @ViewBuilder
    private var captureButtons: some View {
        VStack(spacing: 8) {
            #if os(iOS)
            // The camera leads. The library is the secondary path.
            Button {
                isShowingCamera = true
            } label: {
                Label("Take Photo", systemImage: "camera.fill")
            }
            .buttonStyle(.borderedProminent)
            #endif

            PhotosPicker(selection: $photoItem, matching: .images) {
                Label("Choose Photo", systemImage: "photo.on.rectangle")
            }
            #if os(macOS)
            ChooseFileButton(isPresented: $showingFileImporter)
            #endif
        }
    }

    @ViewBuilder
    private func resultsList(_ results: [IdentificationResult]) -> some View {
        #if os(macOS)
        macResults(results)
        #else
        resultsListIOS(results)
        #endif
    }

    private static let cautionNote = "Fine-grained identification is often ambiguous. Check the alternatives before acting on the top match, especially before eating anything."

    private func saveSighting() {
        viewModel.save(context: modelContext)
        viewModel.reset()
    }

    #if os(macOS)
    /// A Mac page rather than a grouped list: the top match leads beside the
    /// photo with its actions, and the alternatives follow as quieter cards.
    private func macResults(_ results: [IdentificationResult]) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let top = results.first {
                    HStack(alignment: .top, spacing: 24) {
                        photo
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) {
                                Text("Best match")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                if viewModel.isRefiningWithServer {
                                    ProgressView().controlSize(.small)
                                }
                            }
                            VStack(alignment: .leading, spacing: 2) {
                                Text(top.species.commonName)
                                    .font(.largeTitle.bold())
                                Text(top.species.scientificName)
                                    .font(.title3)
                                    .italic()
                                    .foregroundStyle(.secondary)
                            }
                            HStack(spacing: 10) {
                                DangerBadge(level: top.species.dangerLevel)
                                IdentificationConfidenceLabel(confidence: top.confidence, isTopResult: true)
                                Label(top.source.displayName, systemImage: top.source.symbolName)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Text(top.species.description)
                                .font(.body)
                                .foregroundStyle(.secondary)
                                .padding(.top, 2)
                            HStack(spacing: 10) {
                                Button(action: saveSighting) {
                                    Label("Save Sighting", systemImage: "square.and.arrow.down")
                                }
                                .buttonStyle(.borderedProminent)
                                NavigationLink {
                                    SpeciesDetailView(result: top)
                                } label: {
                                    Label("Species Details", systemImage: "info.circle")
                                }
                                .buttonStyle(.bordered)
                                Button {
                                    viewModel.reset()
                                } label: {
                                    Label("Identify Another", systemImage: "photo.on.rectangle")
                                }
                                .buttonStyle(.bordered)
                            }
                            .controlSize(.large)
                            .padding(.top, 6)
                        }
                    }
                }

                if results.count > 1 {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Other possible matches")
                            .font(.headline)
                        ForEach(results.dropFirst()) { result in
                            NavigationLink {
                                SpeciesDetailView(result: result)
                            } label: {
                                HStack(spacing: 12) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(result.species.commonName)
                                            .font(.body.weight(.medium))
                                        Text(result.species.scientificName)
                                            .font(.caption)
                                            .italic()
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer(minLength: 12)
                                    Label(result.source.displayName, systemImage: result.source.symbolName)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                    IdentificationConfidenceLabel(confidence: result.confidence, isTopResult: false)
                                    DangerBadge(level: result.species.dangerLevel)
                                    Image(systemName: "chevron.right")
                                        .font(.footnote.weight(.semibold))
                                        .foregroundStyle(.tertiary)
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 10)
                                .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10))
                                .contentShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                Label(Self.cautionNote, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(28)
            .readableWidth(820)
        }
    }

    @ViewBuilder
    private var photo: some View {
        if let data = viewModel.currentImageData, let image = PlatformImage(data: data) {
            Image(platformImage: image)
                .resizable()
                .scaledToFill()
                .frame(width: 200, height: 200)
                .clipShape(RoundedRectangle(cornerRadius: 14))
        }
    }
    #endif

    private func resultsListIOS(_ results: [IdentificationResult]) -> some View {
        List {
            Section {
                ForEach(Array(results.enumerated()), id: \.element.id) { index, result in
                    NavigationLink {
                        SpeciesDetailView(result: result)
                    } label: {
                        IdentificationResultRow(result: result, isTopResult: index == 0)
                    }
                }
            } header: {
                HStack {
                    // A ranked list, not a verdict — named as such so the top
                    // row does not read as the only answer.
                    Text("Ranked matches")
                    if viewModel.isRefiningWithServer {
                        Spacer()
                        ProgressView().controlSize(.small)
                    }
                }
            } footer: {
                Text(Self.cautionNote)
            }

            Section {
                Button(action: saveSighting) {
                    Label("Save sighting", systemImage: "square.and.arrow.down")
                }
                Button {
                    viewModel.reset()
                } label: {
                    Label("Identify another", systemImage: "camera")
                }
            }
        }
    }
}
