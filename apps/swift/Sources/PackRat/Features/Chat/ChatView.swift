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
                VStack(spacing: 0) {
                    messageList
                    if isOnDevice && !isOnDeviceReady {
                        OnDeviceAISetupCard(availability: onDeviceAvailability)
                            .padding(.bottom, 8)
                    }
                    if showSuggestions && (!isOnDevice || isOnDeviceReady) {
                        suggestionsBar
                    }
                    Divider()
                    inputBar
                }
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
        .onAppear(perform: refreshOnDeviceAvailability)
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
                ToolbarItem(placement: .automatic) {
                    Button("Clear", systemImage: "trash") { viewModel.clearHistory() }
                        .disabled(viewModel.messages.count <= 1)
                }
            }
        }
        // No `keyboardDoneButton` here on purpose: the keyboard accessory bar it
        // adds sits in the same place as the composer, so its trailing "Done"
        // landed on top of the send button. Chat already has two dismissal
        // paths — `dismissesKeyboardOnScroll` on the message list, and `send()`
        // clearing `isInputFocused` — so the accessory bar was pure overlap.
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

    // MARK: - Message List

    private var messageList: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 12) {
                    if viewModel.messages.count <= 1 {
                        welcomeHeader
                    }
                    ForEach(viewModel.messages) { message in
                        MessageBubble(message: message)
                            .id(message.id)
                    }
                    if let error = viewModel.error {
                        InlineErrorView(message: error).padding(.horizontal)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 16)
            }
            .onChange(of: viewModel.messages.count) {
                withAnimation(.spring(duration: 0.3)) {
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
            return "I can see this pack's contents — ask about gaps, weight, or what to leave behind"
        }
        if let itemName = viewModel.context.itemName {
            return "Ask about \(itemName) — alternatives, weight savings, or how to care for it"
        }
        if isOnDevice {
            return "Answers come from this device, so they work with no signal"
        }
        return "Ask me anything about gear, trips, or packing strategy"
    }

    private var welcomeHeader: some View {
        VStack(spacing: 10) {
            Circle()
                .fill(Color.accentColor.opacity(0.12))
                .frame(width: 60, height: 60)
                .overlay {
                    Image(systemName: "backpack.fill")
                        .font(.title2)
                        .foregroundStyle(Color.accentColor)
                }
            Text(viewModel.context.packName ?? viewModel.context.itemName ?? "PackRat AI")
                .font(.title3.bold())
                .multilineTextAlignment(.center)
            Text(welcomeSubtitle)
                .font(.callout)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 24)
        .padding(.top, 4)
        .padding(.bottom, 8)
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

    private var suggestionsBar: some View {
        ScrollView(.horizontal, showsIndicators: stripShowsIndicators) {
            HStack(spacing: 8) {
                ForEach(activeSuggestions, id: \.0) { label, prompt in
                    Button {
                        viewModel.inputText = prompt
                        send()
                    } label: {
                        Text(label)
                            .font(.caption.bold())
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color.accentColor.opacity(0.1), in: Capsule())
                            .foregroundStyle(Color.accentColor)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .background(.background.secondary)
    }

    // MARK: - Input Bar

    private var inputBar: some View {
        HStack(alignment: .bottom, spacing: 10) {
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
            // Grows to five lines; Return sends and Option-Return starts a new line.
            TextField("Ask about gear, trips, packing…", text: $viewModel.inputText, axis: .vertical)
                .textFieldStyle(.roundedBorder)
                .lineLimit(1...5)
                .focused($isInputFocused)
                .onSubmit { send() }
                .accessibilityIdentifier("chat_input")
            #else
            TextField("Ask about gear, trips, packing…", text: $viewModel.inputText, axis: .vertical)
                .textFieldStyle(.plain)
                .lineLimit(1...5)
                .padding(.vertical, 8)
                .focused($isInputFocused)
                .onSubmit { send() }
                .accessibilityIdentifier("chat_input")
            #endif

            Group {
                if viewModel.isStreaming {
                    Button(action: viewModel.cancelStreaming) {
                        Image(systemName: "stop.circle.fill")
                            .font(.title2)
                            .foregroundStyle(.red)
                            .symbolEffect(.pulse)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chat_cancel")
                } else {
                    Button(action: send) {
                        Image(systemName: "arrow.up.circle.fill")
                            .font(.title2)
                            .foregroundStyle(canSend ? Color.accentColor : Color.secondary)
                    }
                    .buttonStyle(.plain)
                    .disabled(!canSend)
                    .keyboardShortcut(.return, modifiers: .command)
                    .accessibilityIdentifier("chat_send")
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.background)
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

// MARK: - Message Bubble

struct MessageBubble: View {
    let message: ChatMessage
    private var isUser: Bool { message.role == .user }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            if isUser {
                Spacer(minLength: 48)
                bubbleContent
                userAvatar
            } else {
                aiAvatar
                bubbleContent
                Spacer(minLength: 48)
            }
        }
        .transition(.asymmetric(
            insertion: .move(edge: isUser ? .trailing : .leading).combined(with: .opacity),
            removal: .opacity
        ))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(message.content.isEmpty ? (isUser ? "User message" : "Assistant is typing") : message.content)
        .accessibilityIdentifier(isUser ? "chat_message_user" : "chat_message_assistant")
    }

    @ViewBuilder
    private var bubbleContent: some View {
        if message.content.isEmpty && message.toolInvocations.isEmpty && !isUser {
            TypingIndicator()
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .background(.fill.secondary, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        } else if isUser {
            Text(message.content)
                .textSelection(.enabled)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .foregroundStyle(.white)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if !message.toolInvocations.isEmpty {
                    ToolInvocationsView(invocations: message.toolInvocations)
                }
                if !message.content.isEmpty {
                    Markdown(message.content)
                        .markdownTheme(.chatBubble)
                        .textSelection(.enabled)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(.fill.secondary, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                }
            }
        }
    }

    private var aiAvatar: some View {
        Circle()
            .fill(Color.accentColor.opacity(0.12))
            .frame(width: 28, height: 28)
            .overlay {
                Image(systemName: "backpack.fill")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Color.accentColor)
            }
    }

    private var userAvatar: some View {
        Circle()
            .fill(.fill.secondary)
            .frame(width: 28, height: 28)
            .overlay {
                Image(systemName: "person.fill")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
    }
}

private extension Theme {
    /// GitHub's markdown styling without its page background, which drew a
    /// hard-edged rectangle behind every reply instead of letting the bubble show.
    static let chatBubble = Theme.gitHub.text {
        ForegroundColor(.primary)
        FontSize(16)
    }
}

// MARK: - Typing Indicator

struct TypingIndicator: View {
    @State private var phase = 0

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { i in
                Circle()
                    .fill(Color.secondary.opacity(phase == i ? 1 : 0.3))
                    .frame(width: 7, height: 7)
                    .scaleEffect(phase == i ? 1.2 : 0.9)
                    .animation(.easeInOut(duration: 0.35), value: phase)
            }
        }
        .onAppear {
            Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { _ in
                phase = (phase + 1) % 3
            }
        }
    }
}
