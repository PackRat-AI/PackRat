import Foundation

protocol ChatServicing: Sendable {
    func sendMessage(messages: [ChatMessage], context: ChatContext) async -> AsyncThrowingStream<String, Error>
    /// Same as above, with the place the user wants answers grounded in.
    /// Services that have no use for it fall back to the location-free call.
    func sendMessage(
        messages: [ChatMessage],
        context: ChatContext,
        location: ChatLocation?
    ) async -> AsyncThrowingStream<String, Error>
}

extension ChatServicing {
    func sendMessage(messages: [ChatMessage]) async -> AsyncThrowingStream<String, Error> {
        await sendMessage(messages: messages, context: .general)
    }

    func sendMessage(
        messages: [ChatMessage],
        context: ChatContext,
        location: ChatLocation?
    ) async -> AsyncThrowingStream<String, Error> {
        await sendMessage(messages: messages, context: context)
    }
}

final class ChatService: ChatServicing {
    static let shared = ChatService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    func sendMessage(messages: [ChatMessage], context: ChatContext = .general) async -> AsyncThrowingStream<String, Error> {
        await sendMessage(messages: messages, context: context, location: nil)
    }

    func sendMessage(
        messages: [ChatMessage],
        context: ChatContext,
        location: ChatLocation?
    ) async -> AsyncThrowingStream<String, Error> {
        let body = ChatRequest(messages: messages, context: context, location: location)
        let endpoint = Endpoint(.post, "/api/chat", body: body)
        return await api.stream(endpoint)
    }
}
