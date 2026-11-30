import SwiftUI

/// Ask Claude about the game, in the card over the game: the answer streams in as it is written.
/// Above it, only what is needed to get going: install Claude Code, sign in, or who is signed in.
struct AskView: View {
    @Bindable var chat: ClaudeChat
    let model: CompanionModel
    @State private var draft = ""
    @FocusState private var typing: Bool

    private let gold = Color(red: 0.94, green: 0.77, blue: 0.10)

    var body: some View {
        VStack(spacing: 0) {
            switch chat.status {
            case .ready:
                if model.gameWindowLabel == nil { blind }
                conversation
                composer
            default:
                setup.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .foregroundStyle(.white)
        .task { await chat.refresh() }
    }

    // MARK: Getting going

    @ViewBuilder private var setup: some View {
        VStack(spacing: 14) {
            Image(systemName: "sparkles").font(.system(size: 30)).foregroundStyle(gold)
            Text("Ask Claude about the game").font(.system(size: 17, weight: .semibold))
            Group {
                switch chat.status {
                case .checking:
                    ProgressView().controlSize(.small)
                case .notInstalled:
                    note("Claude Code isn't on this Mac yet. It's Anthropic's official app; you sign in with your own Claude account.")
                    button("Install Claude Code") { chat.install() }
                case .outdated:
                    note("Claude Code is too old for this. Update it, then try again.")
                    button("Update Claude Code") { chat.install() }
                case .installing(let text):
                    ProgressView().controlSize(.small)
                    note(text)
                case .loggedOut:
                    note("Claude Code is installed but not signed in.")
                    button("Sign in to Claude") { chat.signIn() }
                case .signingIn:
                    ProgressView().controlSize(.small)
                    note("Finish signing in in the browser that opened. This updates by itself.")
                    Button("Cancel") { Task { await chat.refresh() } }.buttonStyle(.plain).foregroundStyle(.white.opacity(0.6))
                case .failed(let text):
                    note(text)
                    button("Try again") { Task { await chat.refresh() } }
                case .ready:
                    EmptyView()
                }
            }
        }
        .padding(24)
        .multilineTextAlignment(.center)
    }

    private func note(_ text: String) -> some View {
        Text(text).font(.system(size: 13)).foregroundStyle(.white.opacity(0.7)).frame(maxWidth: 380)
    }

    private func button(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(.black)
                .padding(.horizontal, 18).padding(.vertical, 9)
                .background(Capsule().fill(gold))
        }
        .buttonStyle(.plain)
    }

    /// No game window is being read: no picture, no map. Say so, with the way to fix it.
    private var blind: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Image(systemName: "eye.slash").foregroundStyle(gold)
                Text("Claude can't see the game: no game window is chosen.").font(.system(size: 12, weight: .semibold))
                Spacer(minLength: 4)
                Button("Choose game window") { model.chooseGameWindow() }
                    .buttonStyle(.plain).font(.system(size: 12, weight: .semibold)).foregroundStyle(.black)
                    .padding(.horizontal, 10).padding(.vertical, 5).background(Capsule().fill(gold))
            }
            if !model.canFindWindow {
                Text("To find it by itself every time, allow Maple Atlas Companion in System Settings › Privacy & Security › Screen Recording, then reopen it.")
                    .font(.system(size: 11)).foregroundStyle(.white.opacity(0.6))
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.07)))
        .padding(.horizontal, 12).padding(.top, 8)
    }

    // MARK: Talking

    private var conversation: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if chat.messages.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Ask anything about the game.").font(.system(size: 14, weight: .semibold))
                            Text("Claude knows your map, your route and your quests, and can look at the game. Try: where does Iron Ore drop? · is this worth selling? · what should I do next?")
                                .font(.system(size: 12)).foregroundStyle(.white.opacity(0.6))
                        }
                        .padding(.top, 6)
                    }
                    ForEach(chat.messages) { m in
                        bubble(m).id(m.id)
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
            }
            .onChange(of: chat.messages.last?.text) { _, _ in
                if let last = chat.messages.last { proxy.scrollTo(last.id, anchor: .bottom) }
            }
        }
    }

    private func bubble(_ m: ClaudeChat.Message) -> some View {
        HStack {
            if m.fromPlayer { Spacer(minLength: 40) }
            Group {
                if !m.fromPlayer, m.text.isEmpty, !m.done {
                    ProgressView().controlSize(.small).padding(.vertical, 2)
                } else {
                    Text(m.text).textSelection(.enabled)
                }
            }
            .font(.system(size: 13))
            .foregroundStyle(m.failed ? Color(red: 1, green: 0.6, blue: 0.55) : .white)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: 12).fill(m.fromPlayer ? Color.white.opacity(0.16) : Color.white.opacity(0.06)))
            if !m.fromPlayer { Spacer(minLength: 40) }
        }
    }

    private var composer: some View {
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                TextField("Ask about the game…", text: $draft, axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(.system(size: 13))
                    .lineLimit(1...4)
                    .focused($typing)
                    .onSubmit(send)
                    .padding(.horizontal, 12).padding(.vertical, 9)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.08)))
                if chat.busy {
                    Button { chat.stop() } label: { Image(systemName: "stop.fill").frame(width: 30, height: 30).background(Circle().fill(Color.white.opacity(0.14))) }
                        .buttonStyle(.plain).help("Stop")
                } else {
                    Button(action: send) {
                        Image(systemName: "arrow.up").font(.system(size: 13, weight: .bold)).foregroundStyle(.black)
                            .frame(width: 30, height: 30).background(Circle().fill(gold))
                    }
                    .buttonStyle(.plain).disabled(draft.trimmingCharacters(in: .whitespaces).isEmpty).help("Ask")
                }
            }
            HStack(spacing: 10) {
                Toggle(isOn: $chat.includePicture) { Text("Send a picture of the game").font(.system(size: 11)) }
                    .toggleStyle(.checkbox)
                // What Claude gets with the next question, so it is never a guess.
                Text("Claude sees: " + model.liveStatus).font(.system(size: 11)).lineLimit(1).foregroundStyle(.white.opacity(0.5))
                    .help("The map and the picture that go with your question")
                Spacer()
                if !chat.messages.isEmpty {
                    Button("New chat") { chat.clear() }.buttonStyle(.plain).font(.system(size: 11)).foregroundStyle(.white.opacity(0.6))
                }
                if case .ready(let email) = chat.status {
                    Menu {
                        if let email { Text("Signed in as \(email)") }
                        Button("Sign out") { chat.signOut() }
                    } label: { Image(systemName: "person.crop.circle").foregroundStyle(.white.opacity(0.6)) }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                }
            }
            .foregroundStyle(.white.opacity(0.7))
        }
        .padding(.horizontal, 12).padding(.bottom, 10).padding(.top, 6)
        .onAppear { typing = true }
    }

    private func send() {
        let q = draft
        guard !q.trimmingCharacters(in: .whitespaces).isEmpty, !chat.busy else { return }
        draft = ""
        chat.ask(q)
    }
}
