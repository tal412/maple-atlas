import AppKit
import SwiftUI
import WebKit

/// A floating panel over the game, also over a game in full screen (its own Space), that takes
/// the keyboard without making this app active, so the game's screen never switches away.
final class OverlayPanel: NSPanel {
    var onEscape: (() -> Void)?
    var onKey: ((String) -> Bool)?

    init(size: CGSize) {
        super.init(contentRect: CGRect(origin: .zero, size: size), styleMask: [.borderless, .nonactivatingPanel, .resizable], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = NSWindow.Level(rawValue: NSWindow.Level.screenSaver.rawValue - 1)
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        becomesKeyOnlyIfNeeded = false
        isMovableByWindowBackground = false
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func cancelOperation(_ sender: Any?) { onEscape?() }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command,
           let chars = event.charactersIgnoringModifiers, Int(chars) != nil, onKey?(chars) == true { return true }
        return super.performKeyEquivalent(with: event)
    }

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { onEscape?(); return }
        if let chars = event.charactersIgnoringModifiers, onKey?(chars) == true { return }
        super.keyDown(with: event)
    }
}

/// One entry of the Atlas menu.
struct AtlasMenuEntry: Identifiable {
    let id = UUID()
    let symbol: String
    let title: String
    var detail = ""
    var shortcut = ""
    var on: Bool?
    let run: () -> Void
}

@MainActor @Observable
final class AtlasMenuState {
    var status = ""
    var entries: [AtlasMenuEntry] = []
    var hovered: UUID?
    var pick: (AtlasMenuEntry) -> Void = { _ in }
}

/// ⌃⌥M: the Atlas menu pops up over the game (in its middle): Maple Atlas, search, quests,
/// directions, Look and the on-game navigation. A number key or a click picks an entry; Esc, ⌃⌥M
/// again or a click outside closes it.
@MainActor
final class AtlasMenuController {
    var gameFrame: () -> CGRect? = { nil }
    private let state = AtlasMenuState()
    private var panel: OverlayPanel?
    private var observer: NSObjectProtocol?

    var isOpen: Bool { panel?.isVisible == true }

    func toggle(status: String, entries: [AtlasMenuEntry]) {
        if isOpen { close(); return }
        state.status = status
        state.entries = entries
        state.hovered = nil
        state.pick = { [weak self] entry in self?.close(); entry.run() }
        if panel == nil {
            let p = OverlayPanel(size: CGSize(width: 360, height: 420))
            p.styleMask.remove(.resizable)
            p.contentView = NSHostingView(rootView: AtlasMenuCard(state: state))
            p.onEscape = { [weak self] in self?.close() }
            p.onKey = { [weak self] key in
                guard let self, let n = Int(key), n >= 1, n <= self.state.entries.count else { return false }
                self.state.pick(self.state.entries[n - 1])
                return true
            }
            panel = p
        }
        guard let panel else { return }
        panel.contentView?.layoutSubtreeIfNeeded()
        let size = panel.contentView?.fittingSize ?? CGSize(width: 360, height: 420)
        let area = gameFrame() ?? NSScreen.main?.visibleFrame ?? .zero
        panel.setFrame(CGRect(x: area.midX - size.width / 2, y: area.midY - size.height / 2, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless()
        panel.makeKey()
        // A click outside (back in the game) closes it.
        observer = NotificationCenter.default.addObserver(forName: NSWindow.didResignKeyNotification, object: panel, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.close() }
        }
    }

    func close() {
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        panel?.orderOut(nil)
    }
}

private struct AtlasMenuCard: View {
    let state: AtlasMenuState

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 10) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 28, height: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Maple Atlas").font(.system(size: 15, weight: .semibold))
                    Text(state.status).font(.system(size: 12)).foregroundStyle(.white.opacity(0.7)).lineLimit(1)
                }
                Spacer(minLength: 0)
                Text("⌃⌥M").font(.system(size: 11, weight: .medium)).foregroundStyle(.white.opacity(0.5))
            }
            .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 8)
            ForEach(Array(state.entries.enumerated()), id: \.element.id) { i, entry in
                Button { state.pick(entry) } label: {
                    HStack(spacing: 12) {
                        Text("\(i + 1)").font(.system(size: 11, weight: .bold).monospacedDigit()).foregroundStyle(.white.opacity(0.45)).frame(width: 12)
                        Image(systemName: entry.symbol).font(.system(size: 15, weight: .medium)).frame(width: 22)
                            .foregroundStyle(Color(red: 0.94, green: 0.77, blue: 0.10))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(entry.title).font(.system(size: 14, weight: .medium))
                            if !entry.detail.isEmpty { Text(entry.detail).font(.system(size: 11)).foregroundStyle(.white.opacity(0.6)).lineLimit(1) }
                        }
                        Spacer(minLength: 8)
                        if let on = entry.on {
                            Text(on ? "On" : "Off").font(.system(size: 11, weight: .semibold)).foregroundStyle(on ? Color(red: 0.45, green: 0.9, blue: 0.55) : .white.opacity(0.5))
                        }
                        if !entry.shortcut.isEmpty { Text(entry.shortcut).font(.system(size: 11)).foregroundStyle(.white.opacity(0.5)) }
                    }
                    .padding(.horizontal, 12).padding(.vertical, 7)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 10).fill(state.hovered == entry.id ? Color.white.opacity(0.12) : .clear))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .onHover { inside in state.hovered = inside ? entry.id : (state.hovered == entry.id ? nil : state.hovered) }
            }
            Text("Press a number, or click. Esc closes.").font(.system(size: 11)).foregroundStyle(.white.opacity(0.45))
                .padding(.horizontal, 14).padding(.top, 6).padding(.bottom, 12)
        }
        .padding(.horizontal, 4)
        .frame(width: 360)
        .foregroundStyle(.white)
        .background(RoundedRectangle(cornerRadius: 20).fill(Color.black.opacity(0.86)))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.18), lineWidth: 1))
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// The overlay's tabs. Each is one number key (or ⌘ and the number while typing).
enum OverlayTab: String, CaseIterable, Identifiable {
    case map, search, quests, directions, look, ask, companion
    var id: String { rawValue }
    var title: String {
        switch self {
        case .map: "Map"
        case .search: "Search"
        case .quests: "Quests"
        case .directions: "Directions"
        case .look: "Look"
        case .ask: "Ask"
        case .companion: "Companion"
        }
    }
    var symbol: String {
        switch self {
        case .map: "map"
        case .search: "magnifyingglass"
        case .quests: "scroll"
        case .directions: "point.topleft.down.to.point.bottomright.curvepath"
        case .look: "photo"
        case .ask: "sparkles"
        case .companion: "gearshape"
        }
    }
}

@MainActor @Observable
final class AtlasCardState {
    var tab = OverlayTab.map
    var hovered: OverlayTab?
}

extension OverlayTab {
    /// The map and Look need room; the rest are a small card with only themselves in it.
    var isLarge: Bool { self == .map || self == .look }
    /// Drawn by the app itself (not the page): Ask and the companion's settings.
    var isNative: Bool { self == .ask || self == .companion }
}

/// Maple Atlas over the game, in the same dark card as the Atlas menu: numbered tabs, and under
/// them one view at a time. Quests, Search, Directions and Companion are a small card with only
/// that view (the page shows nothing else: data-atlas-view); the map and Look get a large one.
/// The page's web view moves into the card and back to the app's window when the card closes.
/// It never brings the app's window forward.
@MainActor
final class AtlasPopupController {
    var gameFrame: () -> CGRect? = { nil }
    var onClosed: () -> Void = {}
    /// A tab was picked (a click or its number): the model shows it.
    var onTab: (OverlayTab) -> Void = { _ in }
    let state = AtlasCardState()
    private var panel: OverlayPanel?
    private var webSlot: NSView?
    private var companionSlot: NSView?
    private var askSlot: NSView?
    private var observer: NSObjectProtocol?

    var isOpen: Bool { panel?.isVisible == true }

    func open(_ browser: AtlasBrowser, model: CompanionModel) {
        if panel == nil {
            let p = OverlayPanel(size: CGSize(width: 540, height: 640))
            p.minSize = CGSize(width: 420, height: 360)
            p.appearance = NSAppearance(named: .darkAqua)
            let root = NSView()
            root.wantsLayer = true
            root.layer?.cornerRadius = 20
            root.layer?.masksToBounds = true
            root.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.86).cgColor
            root.layer?.borderColor = NSColor.white.withAlphaComponent(0.18).cgColor
            root.layer?.borderWidth = 1
            let header = NSHostingView(rootView: OverlayHeader(model: model, state: state, pick: { [weak self] tab in self?.onTab(tab) }, close: { [weak self] in self?.close() }))
            let web = NSView()
            web.wantsLayer = true
            web.layer?.cornerRadius = 14
            web.layer?.masksToBounds = true
            // The settings sit in a plain view: a hidden SwiftUI view still takes the mouse (the
            // page's clicks lost their release to it), a hidden plain view does not.
            let settings = NSHostingView(rootView: ContentView(model: model).scrollContentBackground(.hidden).frame(maxWidth: 640).frame(maxWidth: .infinity))
            settings.frame = .zero
            settings.autoresizingMask = [.width, .height]
            let companion = NSView()
            companion.addSubview(settings)
            companion.wantsLayer = true
            companion.layer?.cornerRadius = 14
            companion.layer?.masksToBounds = true
            companion.isHidden = true
            let chat = NSHostingView(rootView: AskView(chat: model.claude, model: model))
            chat.frame = .zero
            chat.autoresizingMask = [.width, .height]
            let ask = NSView()
            ask.addSubview(chat)
            ask.isHidden = true
            for v in [header, web, companion, ask] as [NSView] { v.translatesAutoresizingMaskIntoConstraints = false; root.addSubview(v) }
            NSLayoutConstraint.activate([
                header.topAnchor.constraint(equalTo: root.topAnchor), header.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                header.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            ])
            for v in [web, companion, ask] as [NSView] {
                NSLayoutConstraint.activate([
                    v.topAnchor.constraint(equalTo: header.bottomAnchor), v.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 10),
                    v.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -10), v.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -10),
                ])
            }
            p.contentView = root
            p.onEscape = nil  // Esc belongs to the page (it closes its own dialogs)
            p.onKey = { [weak self] key in
                guard let self, let n = Int(key), n >= 1, n <= OverlayTab.allCases.count else { return false }
                self.onTab(OverlayTab.allCases[n - 1])
                return true
            }
            panel = p
            webSlot = web
            companionSlot = companion
            askSlot = ask
        }
        guard let panel, let webSlot else { return }
        panel.setFrame(frame(for: state.tab), display: false)
        browser.move(to: webSlot)
        browser.setOverlay(true)
        panel.orderFrontRegardless()
        panel.makeKey()
        show(state.tab, browser: browser)
        // Clicking back into the game puts it away.
        observer = NotificationCenter.default.addObserver(forName: NSWindow.didResignKeyNotification, object: panel, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.close() }
        }
    }

    /// Over the game's middle: small for one list, large for the map and Look.
    private func frame(for tab: OverlayTab) -> CGRect {
        let area = gameFrame() ?? NSScreen.main?.visibleFrame ?? .zero
        let size = tab.isLarge
            ? CGSize(width: max(760, min(1240, area.width * 0.86)), height: max(480, min(880, area.height * 0.88)))
            : CGSize(width: 540, height: max(420, min(760, area.height * 0.82)))
        return CGRect(x: area.midX - size.width / 2, y: area.midY - size.height / 2, width: size.width, height: size.height).integral
    }

    /// Shows a tab: the page in that view, or the settings for Companion. The card changes size
    /// when the tab needs another one.
    func show(_ tab: OverlayTab, browser: AtlasBrowser) {
        state.tab = tab
        if !tab.isNative { browser.setView(tab.rawValue) }
        companionSlot?.isHidden = tab != .companion
        askSlot?.isHidden = tab != .ask
        webSlot?.isHidden = tab.isNative
        if let panel, panel.frame.size != frame(for: tab).size { panel.setFrame(frame(for: tab), display: true, animate: false) }
        panel?.makeFirstResponder(tab == .companion ? companionSlot : tab == .ask ? askSlot : browser.webView)
    }

    /// The card's current size class differs from a tab's (the page re-lays itself out).
    func resizes(to tab: OverlayTab) -> Bool { isOpen && state.tab.isLarge != tab.isLarge }

    func close() {
        guard isOpen else { return }
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        panel?.orderOut(nil)
        onClosed()
    }
}

/// The card's header: the app icon, the numbered tabs (the open one with its name) and ×.
private struct OverlayHeader: View {
    let model: CompanionModel
    let state: AtlasCardState
    let pick: (OverlayTab) -> Void
    let close: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 24, height: 24)
                .help(model.liveStatus)
            HStack(spacing: 2) {
                ForEach(Array(OverlayTab.allCases.enumerated()), id: \.element.id) { i, tab in
                    let on = state.tab == tab
                    Button { pick(tab) } label: {
                        HStack(spacing: 6) {
                            Text("\(i + 1)").font(.system(size: 10, weight: .bold).monospacedDigit()).foregroundStyle(.white.opacity(0.4))
                            Image(systemName: tab.symbol).font(.system(size: 13, weight: .medium))
                                .foregroundStyle(Color(red: 0.94, green: 0.77, blue: 0.10))
                            if on { Text(tab.title).font(.system(size: 13, weight: .semibold)) }
                        }
                        .padding(.horizontal, 9).padding(.vertical, 6)
                        .background(RoundedRectangle(cornerRadius: 9).fill(on ? Color.white.opacity(0.16) : state.hovered == tab ? Color.white.opacity(0.08) : .clear))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .onHover { inside in state.hovered = inside ? tab : (state.hovered == tab ? nil : state.hovered) }
                    .help("\(tab.title) · \(i + 1)")
                }
            }
            Spacer(minLength: 6)
            if state.tab.isLarge {
                Text(model.liveStatus).font(.system(size: 11)).foregroundStyle(.white.opacity(0.55)).lineLimit(1)
            }
            Button(action: close) {
                Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).frame(width: 24, height: 24)
                    .background(Circle().fill(Color.white.opacity(0.10)))
            }
            .buttonStyle(.plain).help("Back to the game (⌃⌥W)")
        }
        .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 8)
        .foregroundStyle(.white)
    }
}
