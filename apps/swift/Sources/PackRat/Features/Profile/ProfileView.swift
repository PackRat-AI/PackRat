import SwiftUI
import NukeUI
import PhotosUI
import Sentry

struct ProfileView: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(AppState.self) private var appState
    @State private var firstName = ""
    @State private var lastName = ""
    @State private var isSaving = false
    @State private var saveError: String?
    @State private var saveSuccess = false
    @State private var showingSignOutAlert = false
    @State private var showingDeleteAccountAlert = false
    @State private var avatarPhotoItem: PhotosPickerItem?
    @State private var isUploadingAvatar = false
    @State private var isDeletingAccount = false
    #if os(macOS)
    @State private var showingAvatarPicker = false
    #endif

    var body: some View {
        Group {
            if authManager.isAuthenticated {
                authenticatedProfile
            } else {
                guestProfile
            }
        }
        .navigationTitle("Profile")
        .onAppear { prefill() }
        .alert("Delete Account", isPresented: $showingDeleteAccountAlert) {
            Button("Delete Account", role: .destructive) {
                UserAction.start { await deleteAccount() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This will permanently delete your account and all your data, including packs, trips, and templates. This action cannot be undone.")
        }
    }

    private var authenticatedProfile: some View {
        profileForm
    }

    private var guestProfile: some View {
        Form {
            Section {
                HStack(spacing: 12) {
                    Image(systemName: "person.crop.circle")
                        .font(.title2)
                        .foregroundStyle(.tint)
                        .frame(width: 40, height: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Guest Mode")
                            .font(.headline)
                        Text("Local packs and trips stay on this device.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.vertical, 4)
            }

            tripStatsSection

            Section {
                Button {
                    authManager.signOut()
                } label: {
                    Label("Sign In or Create Account", systemImage: "person.badge.key")
                }
            } footer: {
                Text("An account unlocks sync, social features, AI tools, templates, and profile settings.")
            }
        }
        .packRatFormStyle()
    }

    /// Personal stats live under the "me" tab, as in Strava, Komoot and
    /// AllTrails. Shown once a trip has finished; until then there is nothing
    /// to open.
    @ViewBuilder
    private var tripStatsSection: some View {
        if NavItem.tripStats.isFeatureEnabled {
            let stats = TripStats(trips: appState.tripsVM.trips, packs: appState.packsVM.packs)
            if !stats.isEmpty {
                Section {
                    NavigationLink {
                        TripStatsView()
                    } label: {
                        TripStatsTeaser(stats: stats, showsChevron: false)
                    }
                    .accessibilityIdentifier("profile_trip_stats_row")
                }
            }
        }
    }

    @ViewBuilder
    private var sharedPacksSection: some View {
        if NavItem.sharedPacks.isFeatureEnabled {
            Section {
                NavigationLink {
                    SharedPacksView().environment(appState)
                } label: {
                    LabeledContent {
                        if let total = SharedPacksStore.shared.total {
                            Text("\(total)")
                        }
                    } label: {
                        Label("Shared Packs", systemImage: "person.2")
                    }
                }
                .accessibilityIdentifier("profile_shared_packs_row")
            }
            .task { await SharedPacksStore.shared.loadAll() }
        }
    }

    private var profileForm: some View {
        Form {
            Section {
                HStack {
                    Spacer()
                    avatarSection
                    Spacer()
                }
                .padding(.vertical, 8)
            }
            .listRowBackground(Color.clear)

            tripStatsSection
            sharedPacksSection

            if authManager.isSignInExpired {
                Section {
                    Label {
                        Text("Sign in to sync your changes.")
                    } icon: {
                        Image(systemName: "person.crop.circle.badge.exclamationmark")
                            .foregroundStyle(.orange)
                    }
                    .accessibilityIdentifier("profile_sign_in_to_sync")
                    SignInToSyncButton()
                } footer: {
                    Text("Your packs and trips keep working on this device. Your changes sync once you sign in.")
                }
            }

            Section("Account Info") {
                LabeledContent("Email") {
                    Text(authManager.currentUser?.email ?? "")
                        .foregroundStyle(.secondary)
                }
                TextField("First Name", text: $firstName)
                TextField("Last Name", text: $lastName)
            }

            Section("Role") {
                LabeledContent("Account Type") {
                    Text(authManager.currentUser?.role?.capitalized ?? "User")
                        .foregroundStyle(.secondary)
                }
                LabeledContent("Member Since") {
                    if let date = authManager.currentUser?.createdAt?.toDate() {
                        Text(date.formatted(date: .abbreviated, time: .omitted))
                            .foregroundStyle(.secondary)
                    }
                }
            }

            if let error = saveError {
                Section { InlineErrorView(message: error) }
            }

            if saveSuccess {
                Section {
                    Label("Profile updated", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                }
            }

            Section {
                Button {
                    save()
                } label: {
                    if isSaving {
                        HStack {
                            ProgressView().controlSize(.small)
                            Text("Saving…")
                        }
                    } else {
                        Text("Save Changes")
                    }
                }
                .disabled(isSaving || !hasChanges)
            }

            Section {
                Button("Sign Out", role: .destructive) {
                    showingSignOutAlert = true
                }
                // On the button, so the confirmation points at what was tapped.
                .signOutConfirmation(isPresented: $showingSignOutAlert)
                Button("Delete Account", role: .destructive) {
                    showingDeleteAccountAlert = true
                }
                .disabled(isDeletingAccount)
            }
        }
        .packRatFormStyle()
        #if os(macOS)
        .frame(maxWidth: 500)
        #endif
    }

    // MARK: - Avatar

    private var avatarSection: some View {
        ZStack(alignment: .bottomTrailing) {
            if let imageURL = APIClient.resolvedImageURL(authManager.currentUser?.avatarUrl) {
                LazyImage(url: imageURL) { state in
                    if let image = state.image {
                        image.resizable().scaledToFill()
                    } else {
                        initialsCircle
                    }
                }
                .frame(width: 80, height: 80)
                .clipShape(Circle())
            } else {
                initialsCircle
            }

            if isUploadingAvatar {
                ProgressView().inlineSpinnerSize()
                    .controlSize(.small)
                    .padding(6)
                    .background(.regularMaterial, in: Circle())
                    .offset(x: 4, y: 4)
            } else {
                #if os(iOS)
                PhotosPicker(selection: $avatarPhotoItem, matching: .images) {
                    Image(systemName: "pencil.circle.fill")
                        .font(.title3)
                        .foregroundStyle(.tint)
                        .background(Circle().fill(.background))
                }
                .offset(x: 4, y: 4)
                #else
                Button {
                    showingAvatarPicker = true
                } label: {
                    Image(systemName: "pencil.circle.fill")
                        .font(.title3)
                        .foregroundStyle(.tint)
                        .background(Circle().fill(.background))
                }
                .buttonStyle(.plain)
                .offset(x: 4, y: 4)
                #endif
            }
        }
        #if os(iOS)
        .onChange(of: avatarPhotoItem) { _, item in
            guard let item else { return }
            UserAction.start {
                defer { avatarPhotoItem = nil }
                guard let data = try? await item.loadTransferable(type: Data.self),
                      let image = UIImage(data: data) else { return }
                guard data.count <= Self.avatarMaxBytes else {
                    saveError = "Image is too large. Please choose a photo under 5MB."
                    return
                }
                await uploadAvatar(image: image)
            }
        }
        #endif
        #if os(macOS)
        .fileImporter(
            isPresented: $showingAvatarPicker,
            allowedContentTypes: [.image],
            allowsMultipleSelection: false
        ) { result in
            guard let url = try? result.get().first else { return }
            UserAction.start { await uploadAvatar(url: url) }
        }
        #endif
    }

    private var initialsCircle: some View {
        Circle()
            .fill(.tint.opacity(0.15))
            .frame(width: 80, height: 80)
            .overlay {
                Text(authManager.currentUser?.initials ?? "?")
                    .font(.title.bold())
                    .foregroundStyle(.tint)
            }
    }

    // MARK: - Helpers

    private var hasChanges: Bool {
        firstName != (authManager.currentUser?.firstName ?? "")
        || lastName != (authManager.currentUser?.lastName ?? "")
    }

    private func prefill() {
        firstName = authManager.currentUser?.firstName ?? ""
        lastName = authManager.currentUser?.lastName ?? ""
    }

    private func save() {
        isSaving = true
        saveError = nil
        saveSuccess = false
        UserAction.start {
            defer { isSaving = false }
            do {
                struct UpdateBody: Encodable { let firstName: String; let lastName: String }
                let endpoint = Endpoint(.put, "/api/user/profile",
                                       body: UpdateBody(firstName: firstName, lastName: lastName))
                try await APIClient.shared.sendDiscarding(endpoint)
                try await authManager.refreshProfile()
                saveSuccess = true
                Task {
                    try? await Task.sleep(for: .seconds(3))
                    saveSuccess = false
                }
            } catch {
                saveError = error.localizedDescription
            }
        }
    }

    private func deleteAccount() async {
        isDeletingAccount = true
        defer { isDeletingAccount = false }
        do {
            let endpoint = Endpoint(.delete, "/api/auth")
            try await APIClient.shared.sendDiscarding(endpoint)
            try? await authManager.logout()
        } catch {
            saveError = error.localizedDescription
        }
    }

    private func uploadAvatar(avatarUrl: String) async {
        isUploadingAvatar = true
        defer { isUploadingAvatar = false }
        do {
            struct AvatarBody: Encodable { let avatarUrl: String }
            let endpoint = Endpoint(.put, "/api/user/profile", body: AvatarBody(avatarUrl: avatarUrl))
            try await APIClient.shared.sendDiscarding(endpoint)
            try await authManager.refreshProfile()
        } catch {
            saveError = error.localizedDescription
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "profile", key: "feature")
                scope.setTag(value: "updateAvatarUrl", key: "action")
            }
        }
    }

    /// Matches Expo's client-side avatar size guard (profile/index.tsx AVATAR_MAX_BYTES).
    private static let avatarMaxBytes = 5 * 1024 * 1024

    #if os(macOS)
    private func uploadAvatar(url: URL) async {
        guard let userId = authManager.currentUser?.id else { return }
        isUploadingAvatar = true
        do {
            let objectKey = try await UploadService.shared.uploadImage(at: url, userId: userId)
            isUploadingAvatar = false
            await uploadAvatar(avatarUrl: objectKey)
        } catch {
            isUploadingAvatar = false
            saveError = error.localizedDescription
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "profile", key: "feature")
                scope.setTag(value: "uploadAvatar", key: "action")
            }
        }
    }
    #endif

    #if os(iOS)
    private func uploadAvatar(image: UIImage) async {
        guard let userId = authManager.currentUser?.id else { return }
        isUploadingAvatar = true
        do {
            let objectKey = try await UploadService.shared.uploadUIImage(image, userId: userId)
            isUploadingAvatar = false
            await uploadAvatar(avatarUrl: objectKey)
        } catch {
            isUploadingAvatar = false
            saveError = error.localizedDescription
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "profile", key: "feature")
                scope.setTag(value: "uploadAvatar", key: "action")
            }
        }
    }
    #endif
}
