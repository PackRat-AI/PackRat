import SwiftUI
import MarkdownUI

struct ChatView: View {
    @Environment(AuthManager.self) private var authManager
    @Bindable var viewModel: ChatViewModel
    @FocusState private var isInputFocused: Bool
    @Environment(\.scenePhase) private var scenePhase
    /// Re-read on appear and on return to the foreground: Apple Intelligence can
    /// be switched on in Settings while PackRat is in the background.
    @State private var onDeviceAvailability = OnDeviceAIAvailability.current
    @State private var isOnDeviceOffered = ChatViewModel.isOnDeviceOffered
    @State private var isLocationPickerPresented = false
    /// Optional so the view still renders where no `AppState` is injected
    /// (previews, tests); the Weather default location then simply isn't offered.
    @Environment(AppState.self) private var appState: AppState?
    private var qwenStore = QwenModelStore.shared

    init(viewModel: ChatViewModel) {
        self.viewModel = viewModel
    }

    private var isOnDevice: Bool { isOnDeviceOffered && viewModel.mode == .onDevice }

    private var isOnDeviceReady: Bool {
        switch onDeviceAvailability {
        case .apple: return true
        case .qwen: return qwenStore.isDownloaded
        default: return false
        }
    }

    private var canSend: Bool { viewModel.canSend && (!isOnDevice || isOnDeviceReady) }

    private func refreshOnDeviceAvailability() {
        onDeviceAvailability = .current
        isOnDeviceOffered = ChatViewModel.isOnDeviceOffered
        if !isOnDeviceOffered, viewModel.mode == .onDevice, !viewModel.isStreaming {
            viewModel.mode = .cloud
        }
    }

    private var showSuggestions: Bool {
        authManager.isAuthenticated && viewModel.messages.count <= 1 && !viewModel.isStreaming
    }

    /// Sends the message and drops the keyboard, so the reply is not hidden
    /// behind it. The composer is multi-line (`axis: .vertical`), so Return
    /// inserts a newline and never dismisses on its own.
    private func send() {
        guard canSend else { return }
        isInputFocused = false
        viewModel.sendMessage()
    }

    /// Pack-scoped chats are presented inside their own sheet, which supplies
    /// the "Ask AI" title — leaving the generic one here would override it.
    private var navigationTitleText: String {
        if viewModel.context.packName != nil { return "Ask AI" }
        if let itemName = viewModel.context.itemName { return itemName }
        return "AI Assistant"
    }

    /// The generic starter prompts assume no pack context. When scoped to a
    /// pack, offer prompts that exercise the `getPackDetails` tool instead; when
    /// scoped to a single item, the item's own prompts come from `ChatContext`.
    private var activeSuggestions: [(String, String)] {
        guard let packName = viewModel.context.packName else {
            let itemSuggestions = viewModel.context.itemSuggestions
            return itemSuggestions.isEmpty ? Self.suggestions : itemSuggestions
        }
        return [
            ("What's missing?", "Review “\(packName)” and tell me what essential gear is missing."),
            ("Cut weight", "How can I reduce the weight of “\(packName)”? Suggest the biggest wins."),
            ("Heaviest items", "What are the heaviest items in “\(packName)” and what are lighter alternatives?"),
            ("Redundant gear", "Is there anything redundant or unnecessary in “\(packName)”?"),
            ("Rain ready", "Is “\(packName)” ready for wet weather? What should I add?"),
        ]
    }

    var body: some View {
        Group {
            if authManager.isAuthenticated {
                transcript
                    .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar }
            } else {
                GuestLimitedView(
                    "Sign In to Ask the Assistant",
                    subtitle: "The assistant reads your packs and trips to answer questions about them, and that runs on our servers. Your packs and trips stay on this device either way.",
                    systemImage: "sparkles"
                )
            }
        }
        .navigationTitle(navigationTitleText)
        .modeTitleMenu(isOffered: isOnDeviceOffered && authManager.isAuthenticated) { modePicker }
        .modeSubtitle(isOnDeviceOffered && authManager.isAuthenticated ? viewModel.mode.title : nil)
        .onAppear {
            refreshOnDeviceAvailability()
            adoptWeatherLocation()
        }
        .onChange(of: appState?.weatherVM.selectedLocation) { adoptWeatherLocation() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { refreshOnDeviceAvailability() }
        }
        #if os(macOS)
        // A Mac window's scene phase stays active while System Settings is in
        // front, so the return is caught at the app level.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            refreshOnDeviceAvailability()
        }
        #endif
        .toolbar {
            if authManager.isAuthenticated {
                ToolbarItem(placement: .primaryAction) {
                    Button("New Chat", systemImage: "square.and.pencil") {
                        viewModel.clearHistory()
                    }
                    .disabled(!hasConversation)
                    .accessibilityIdentifier("chat_new")
                }
            }
        }
        .sheet(isPresented: $isLocationPickerPresented) {
            ChatLocationPicker(
                selected: viewModel.location,
                savedLocations: appState?.weatherVM.savedLocations ?? [],
                onSelect: viewModel.setLocation
            )
        }
        .sensoryFeedback(.impact(weight: .light), trigger: sentMessageCount)
        // No `keyboardDoneButton` here on purpose: the keyboard accessory bar it
        // adds sits in the same place as the composer, so its trailing "Done"
        // landed on top of the send button. Chat already has two dismissal
        // paths — `dismissesKeyboardOnScroll` on the message list, and `send()`
        // clearing `isInputFocused` — so the accessory bar was pure overlap.
    }

    /// The opening greeting stays in the history the model reads, but the
    /// transcript starts with the user's first message, as in Messages, ChatGPT
    /// and Claude. The empty state does the greeting's job on screen.
    private var visibleMessages: ArraySlice<ChatMessage> {
        guard let first = viewModel.messages.first, first.role == .assistant else {
            return viewModel.messages[...]
        }
        return viewModel.messages.dropFirst()
    }

    private var hasConversation: Bool { !visibleMessages.isEmpty }

    private var sentMessageCount: Int {
        viewModel.messages.lazy.filter { $0.role == .user }.count
    }

    private func adoptWeatherLocation() {
        viewModel.adoptDefaultLocation(appState?.weatherVM.selectedLocation.map(ChatLocation.init))
    }

    // MARK: - Mode

    /// Lives in the navigation title's menu, the system place for choosing how
    /// a screen behaves (a segmented control is for switching views of content).
    private var modePicker: some View {
        Picker("Answers from", selection: $viewModel.mode) {
            ForEach(ChatAIMode.allCases) { mode in
                Text(mode.title).tag(mode)
            }
        }
        .disabled(viewModel.isStreaming)
        .accessibilityIdentifier("chat_mode_picker")
    }

    // MARK: - Transcript

    @ViewBuilder
    private var transcript: some View {
        if !hasConversation && viewModel.error == nil {
            emptyState
        } else {
            messageList
        }
    }

    private var messageList: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 20) {
                    ForEach(visibleMessages) { message in
                        MessageRow(
                            message: message,
                            isStreaming: viewModel.isStreaming && message.id == viewModel.messages.last?.id
                        )
                        .id(message.id)
                    }
                    if let error = viewModel.error {
                        InlineErrorView(message: error)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)
                .padding(.bottom, 12)
                .readableWidth()
            }
            .defaultScrollAnchor(.bottom)
            .onChange(of: viewModel.messages.count) {
                withAnimation(.smooth(duration: 0.3)) {
                    proxy.scrollTo(viewModel.messages.last?.id, anchor: .bottom)
                }
            }
            .dismissesKeyboardOnScroll()
            .onChange(of: viewModel.messages.last?.content) {
                proxy.scrollTo(viewModel.messages.last?.id, anchor: .bottom)
            }
        }
    }

    private var welcomeSubtitle: String {
        if viewModel.context.packName != nil {
            return "I can see this pack's contents. Ask about gaps, weight, or what to leave behind."
        }
        if let itemName = viewModel.context.itemName {
            return "Ask about \(itemName): alternatives, weight savings, or how to care for it."
        }
        if isOnDevice {
            return "Answers come from this device, so they work with no signal."
        }
        return "Ask me anything about gear, trips, or packing strategy."
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Spacer(minLength: 24)
            Image(systemName: viewModel.context == .general ? "sparkles" : "backpack.fill")
                .font(.system(size: 34, weight: .medium))
                .foregroundStyle(Color.accentColor.gradient)
                .frame(width: 72, height: 72)
                .background(Color.accentColor.opacity(0.12), in: Circle())
            Text(viewModel.context.packName ?? viewModel.context.itemName ?? "PackRat AI")
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            Text(welcomeSubtitle)
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 340)
            Spacer(minLength: 24)
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .onTapGesture { isInputFocused = false }
    }

    // MARK: - Suggestions

    private static let suggestions: [(String, String)] = [
        ("Ultralight tips", "What are the best ultralight backpacking tips for cutting pack weight?"),
        ("3-day hike gear", "What gear should I pack for a 3-day summer hiking trip?"),
        ("Layering advice", "Explain the layering system for outdoor clothing."),
        ("Rain prep", "How should I prepare my pack for a rainy backcountry trip?"),
        ("Essential first aid", "What first aid items are must-haves in every pack?"),
        ("Food planning", "How much food should I pack per day for a backpacking trip?"),
    ]

    private var suggestionsStrip: some View {
        ScrollView(.horizontal, showsIndicators: stripShowsIndicators) {
            HStack(spacing: 10) {
                ForEach(activeSuggestions, id: \.0) { label, prompt in
                    Button {
                        viewModel.inputText = prompt
                        send()
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(label)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.primary)
                            Text(prompt)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .lineLimit(2, reservesSpace: true)
                                .multilineTextAlignment(.leading)
                        }
                        .frame(width: 190, alignment: .leading)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(label)
                    .accessibilityHint(prompt)
                }
            }
            .padding(.horizontal, 16)
        }
        .scrollClipDisabled()
    }

    // MARK: - Composer

    private var bottomBar: some View {
        VStack(spacing: 10) {
            if isOnDevice && !isOnDeviceReady {
                OnDeviceAISetupCard(availability: onDeviceAvailability)
            }
            if showSuggestions && (!isOnDevice || isOnDeviceReady) {
                suggestionsStrip
            }
            composer
                .padding(.horizontal, 12)
                .readableWidth()
        }
        .padding(.top, 8)
        .padding(.bottom, 8)
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let location = viewModel.location {
                locationChip(location)
            }
            HStack(alignment: .bottom, spacing: 8) {
                attachMenu
                #if os(macOS)
                // Beside the composer on the Mac: a sheet has no window toolbar,
                // so a toolbar pop-up vanished in Ask AI and left the mode stuck.
                if isOnDeviceOffered && authManager.isAuthenticated {
                    modePicker
                        .pickerStyle(.menu)
                        .labelsHidden()
                        .fixedSize()
                        .help("Answers from")
                }
                #endif
                // Grows to five lines. On the Mac, Return sends and Option-Return
                // starts a new line; on iPhone Return inserts a newline.
                TextField(composerPrompt, text: $viewModel.inputText, axis: .vertical)
                    .textFieldStyle(.plain)
                    .lineLimit(1...6)
                    .padding(.vertical, 6)
                    .focused($isInputFocused)
                    .onSubmit { send() }
                    .accessibilityIdentifier("chat_input")
                sendButton
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .composerSurface()
    }

    private var composerPrompt: String {
        if viewModel.context.packName != nil { return "Ask about this pack" }
        if viewModel.context.itemName != nil { return "Ask about this item" }
        return "Ask about gear, trips, packing…"
    }

    private var attachMenu: some View {
        Menu {
            Button(
                viewModel.location == nil ? "Add Location" : "Change Location",
                systemImage: "location"
            ) {
                isLocationPickerPresented = true
            }
            .accessibilityIdentifier("chat_add_location")
            if viewModel.location != nil {
                Button("Remove Location", systemImage: "location.slash", role: .destructive) {
                    viewModel.setLocation(nil)
                }
            }
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.secondary)
                .frame(width: 32, height: 32)
                .background(.fill.tertiary, in: Circle())
                .contentShape(Circle())
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .menuIndicator(.hidden)
        .fixedSize()
        .accessibilityLabel("Add to Chat")
        .accessibilityIdentifier("chat_attach")
    }

    private func locationChip(_ location: ChatLocation) -> some View {
        HStack(spacing: 0) {
            Button {
                isLocationPickerPresented = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: location.source == .current ? "location.fill" : "mappin.circle.fill")
                        .font(.caption)
                    Text(location.name)
                        .font(.subheadline.weight(.medium))
                        .lineLimit(1)
                }
                .padding(.leading, 10)
                .padding(.trailing, 4)
                .padding(.vertical, 6)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Location, \(location.name)")
            .accessibilityHint("Changes the place the assistant uses.")
            .accessibilityIdentifier("chat_location_chip")

            Button {
                viewModel.setLocation(nil)
            } label: {
                Image(systemName: "xmark")
                    .font(.caption2.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 8)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Remove Location")
            .accessibilityIdentifier("chat_location_remove_chip")
        }
        .foregroundStyle(Color.accentColor)
        .background(Color.accentColor.opacity(0.12), in: Capsule())
        .padding(.top, 2)
        .padding(.leading, 2)
    }

    @ViewBuilder
    private var sendButton: some View {
        if viewModel.isStreaming {
            Button(action: viewModel.cancelStreaming) {
                Image(systemName: "stop.fill")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.background)
                    .frame(width: 32, height: 32)
                    .background(Color.primary, in: Circle())
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Stop Response")
            .accessibilityIdentifier("chat_cancel")
        } else {
            Button(action: send) {
                Image(systemName: "arrow.up")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(canSend ? Color.accentColor : Color.secondary.opacity(0.35), in: Circle())
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
            .keyboardShortcut(.return, modifiers: .command)
            .accessibilityLabel("Send")
            .accessibilityIdentifier("chat_send")
            .animation(.snappy(duration: 0.2), value: canSend)
        }
    }
}

// MARK: - Mode title menu

private extension View {
    /// Where the mode menu lives. On iPhone, tapping the title opens it (the
    /// title goes inline, since iOS only shows a title menu there) and the
    /// current mode sits under the title. iPad and the iPhone app on a Mac
    /// show no title subtitle, and a Mac window title is not a menu outside
    /// document apps, so those get a toolbar pop-up that names the mode itself.
    @ViewBuilder
    func modeTitleMenu<Content: View>(isOffered: Bool, @ViewBuilder content: () -> Content) -> some View {
        if isOffered {
            #if os(iOS)
            if UIDevice.current.userInterfaceIdiom == .phone {
                toolbarTitleMenu { content().pickerStyle(.inline) }
                    .navigationBarTitleDisplayMode(.inline)
            } else {
                modeToolbarPopUp(content())
            }
            #else
            // The Mac puts the picker beside the composer instead (inputBar).
            self
            #endif
        } else {
            self
        }
    }

    #if os(iOS)
    func modeToolbarPopUp<Menu: View>(_ menu: Menu) -> some View {
        toolbar {
            ToolbarItem(placement: .navigation) { menu.pickerStyle(.menu).fixedSize() }
        }
    }
    #endif

    /// The current mode under the title, so the choice is visible without
    /// opening the menu. iPad and the iPhone app on a Mac do not show a title
    /// subtitle; their pop-up names the mode instead.
    @ViewBuilder
    func modeSubtitle(_ subtitle: String?) -> some View {
        #if os(iOS)
        if let subtitle, UIDevice.current.userInterfaceIdiom == .phone, #available(iOS 26.0, *) {
            navigationSubtitle(subtitle)
        } else {
            self
        }
        #else
        if let subtitle { navigationSubtitle(subtitle) } else { self }
        #endif
    }
}

// MARK: - Message Row

/// One turn of the transcript. The user's words sit in a tinted bubble on the
/// trailing edge; the assistant's reply reads full width with no bubble, the
/// layout ChatGPT, Claude and Gemini share because long, formatted answers read
/// like a document rather than a text message.
struct MessageRow: View {
    let message: ChatMessage
    var isStreaming = false

    private var isUser: Bool { message.role == .user }
    private var isWaiting: Bool { !isUser && message.content.isEmpty && message.toolInvocations.isEmpty }

    var body: some View {
        Group {
            if isUser {
                userBubble
            } else {
                assistantReply
            }
        }
        .transition(.opacity.combined(with: .move(edge: .bottom)))
    }

    private var userBubble: some View {
        HStack {
            Spacer(minLength: 56)
            Text(message.content)
                .textSelection(.enabled)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .foregroundStyle(.white)
                .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .contextMenu { copyButton }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(message.content.isEmpty ? "User message" : message.content)
        .accessibilityIdentifier("chat_message_user")
    }

    private var assistantReply: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Accessibility identity lives on the content so the action row
            // below stays reachable as its own buttons.
            VStack(alignment: .leading, spacing: 10) {
                if isWaiting {
                    TypingIndicator()
                        .padding(.vertical, 6)
                }
                if !message.toolInvocations.isEmpty {
                    ToolInvocationsView(invocations: message.toolInvocations)
                }
                if !message.content.isEmpty {
                    Markdown(message.content)
                        .markdownTheme(.chatReply)
                        .textSelection(.enabled)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(isWaiting ? "Assistant is typing" : message.content)
            .accessibilityIdentifier("chat_message_assistant")

            if !isStreaming && !message.content.isEmpty {
                actionRow
                    .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: isStreaming)
    }

    private var actionRow: some View {
        HStack(spacing: 4) {
            Button {
                copyToPasteboard(message.content)
            } label: {
                Image(systemName: "doc.on.doc")
                    .frame(width: 32, height: 32)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Copy")
            ShareLink(item: message.content) {
                Image(systemName: "square.and.arrow.up")
                    .frame(width: 32, height: 32)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Share")
        }
        .buttonStyle(.plain)
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .padding(.leading, -8)
    }

    private var copyButton: some View {
        Button("Copy", systemImage: "doc.on.doc") { copyToPasteboard(message.content) }
    }

    private func copyToPasteboard(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}

private extension Theme {
    /// GitHub's markdown styling without its page background, which drew a
    /// hard-edged rectangle behind every reply.
    static let chatReply = Theme.gitHub.text {
        ForegroundColor(.primary)
        FontSize(17)
    }
}

// MARK: - Composer surface

private extension View {
    /// Liquid Glass on iOS 26 and macOS 26, the material the system uses for
    /// controls that float over content; a bar material with a hairline edge on
    /// earlier releases.
    @ViewBuilder
    func composerSurface() -> some View {
        let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)
        if #available(iOS 26.0, macOS 26.0, *) {
            glassEffect(.regular.interactive(), in: shape)
        } else {
            background(.bar, in: shape)
                .overlay(shape.strokeBorder(.separator, lineWidth: 0.5))
                .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
        }
    }
}

// MARK: - Typing Indicator

struct TypingIndicator: View {
    var body: some View {
        TimelineView(.periodic(from: .now, by: 0.4)) { timeline in
            let phase = Int(timeline.date.timeIntervalSinceReferenceDate / 0.4) % 3
            HStack(spacing: 5) {
                ForEach(0..<3, id: \.self) { i in
                    Circle()
                        .fill(Color.secondary.opacity(phase == i ? 1 : 0.3))
                        .frame(width: 7, height: 7)
                        .scaleEffect(phase == i ? 1.2 : 0.9)
                        .animation(.easeInOut(duration: 0.35), value: phase)
                }
            }
        }
    }
}
