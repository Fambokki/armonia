import Foundation

/// Una riga del testo, con il momento in cui inizia (nil nei testi senza tempi).
struct LyricLine: Identifiable, Hashable {
    let id: Int
    let time: Double?
    let text: String
}

struct Lyrics: Equatable {
    var lines: [LyricLine]
    var synced: Bool
    var instrumental: Bool
}

/// Testi da LRCLIB (lrclib.net): archivio libero e gratuito di testi, spesso sincronizzati.
@MainActor
final class LyricsStore: ObservableObject {
    static let shared = LyricsStore()

    enum State: Equatable { case idle, loading, loaded(Lyrics), missing, failed }

    @Published private(set) var state: State = .idle
    private(set) var trackID: String?
    private var cache: [String: Lyrics?] = [:]
    private var task: Task<Void, Never>?

    func load(for track: Track?, duration: Double) {
        guard let track else { state = .idle; trackID = nil; return }
        guard track.id != trackID || state == .failed else { return }
        trackID = track.id
        task?.cancel()
        if let hit = cache[track.id] {
            state = hit.map { .loaded($0) } ?? .missing
            return
        }
        state = .loading
        let query = LyricsQuery(track: track, duration: duration)
        task = Task { [weak self] in
            do {
                let found = try await LyricsClient.fetch(query)
                guard !Task.isCancelled, let self, self.trackID == track.id else { return }
                self.cache[track.id] = found
                self.state = found.map { .loaded($0) } ?? .missing
            } catch {
                guard !Task.isCancelled, let self, self.trackID == track.id else { return }
                self.state = .failed
            }
        }
    }

    func retry(for track: Track?, duration: Double) {
        trackID = nil
        load(for: track, duration: duration)
    }
}

/// Titolo e artista ripuliti: senza "(Official Video)", "[Lyrics]", "feat. …" e simili.
struct LyricsQuery: Sendable {
    let title: String
    let artist: String
    let album: String?
    let duration: Double

    init(track: Track, duration: Double) {
        var title = track.title
        var artist = track.artist
        // Video caricati come "Artista - Titolo".
        let parts = title.components(separatedBy: " - ")
        if parts.count >= 2 {
            let first = parts[0].lowercased()
            let a = artist.lowercased()
            if a.isEmpty || first.contains(a) || a.contains(first) || a.hasSuffix("topic") || a.hasSuffix("vevo") {
                artist = parts[0]
                title = parts.dropFirst().joined(separator: " - ")
            }
        }
        title = LyricsQuery.clean(title)
        for sep in [", ", " & ", " e ", " x ", " X ", " feat", " ft.", " Feat", " Ft.", " • "] {
            if let r = artist.range(of: sep) { artist = String(artist[..<r.lowerBound]) }
        }
        artist = artist.replacingOccurrences(of: " - Topic", with: "").replacingOccurrences(of: "VEVO", with: "")
        self.title = title.trimmingCharacters(in: .whitespaces)
        self.artist = artist.trimmingCharacters(in: .whitespaces)
        self.album = track.album
        self.duration = duration > 0 ? duration : LyricsQuery.parse(track.duration)
    }

    static func clean(_ s: String) -> String {
        var t = s
        let noise = "official|video|audio|lyric|testo|visualizer|remaster|hd|4k|mv|clip|live session|videoclip"
        // Parentesi tonde/quadre con parole di contorno; feat. tra parentesi.
        t = t.replacingOccurrences(of: "\\s*[\\(\\[][^\\)\\]]*(\(noise)|feat|ft\\.)[^\\)\\]]*[\\)\\]]",
                                   with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: "\\s+(feat\\.?|ft\\.)\\s.*$", with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: "\\s*\\|.*$", with: "", options: .regularExpression)
        return t.trimmingCharacters(in: .whitespaces)
    }

    static func parse(_ d: String?) -> Double {
        guard let d else { return 0 }
        return d.split(separator: ":").reduce(0) { $0 * 60 + (Double($1) ?? 0) }
    }
}

enum LyricsClient {
    private struct Item: Decodable {
        let duration: Double?
        let instrumental: Bool?
        let plainLyrics: String?
        let syncedLyrics: String?
    }

    private static func request(_ path: String, _ items: [URLQueryItem]) async throws -> (Data, Int) {
        var c = URLComponents(string: "https://lrclib.net/api/" + path)!
        c.queryItems = items
        var req = URLRequest(url: c.url!, timeoutInterval: 15)
        req.setValue("Armonia/1.0 (https://github.com/Fambokki/armonia)", forHTTPHeaderField: "User-Agent")
        let (data, resp) = try await URLSession.shared.data(for: req)
        return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
    }

    static func fetch(_ q: LyricsQuery) async throws -> Lyrics? {
        guard !q.title.isEmpty else { return nil }
        // 1) Ricerca esatta (titolo, artista, durata).
        if q.duration > 0 {
            var items = [URLQueryItem(name: "track_name", value: q.title),
                         URLQueryItem(name: "artist_name", value: q.artist),
                         URLQueryItem(name: "duration", value: String(Int(q.duration.rounded())))]
            if let a = q.album, !a.isEmpty { items.append(URLQueryItem(name: "album_name", value: a)) }
            let (data, code) = try await request("get", items)
            if code == 200, let it = try? JSONDecoder().decode(Item.self, from: data), let l = make(it) { return l }
        }
        // 2) Ricerca libera: si sceglie il risultato con la durata più vicina, preferendo quelli sincronizzati.
        let (data, code) = try await request("search", [URLQueryItem(name: "track_name", value: q.title),
                                                        URLQueryItem(name: "artist_name", value: q.artist)])
        guard code == 200, let list = try? JSONDecoder().decode([Item].self, from: data) else {
            if code >= 500 || code == 0 { throw URLError(.badServerResponse) }
            return nil
        }
        let ok = list.filter { q.duration <= 0 || abs(($0.duration ?? q.duration) - q.duration) <= 6 }
        let best = ok.first { $0.syncedLyrics?.isEmpty == false } ?? ok.first { $0.plainLyrics?.isEmpty == false } ?? ok.first
        return best.flatMap(make)
    }

    private static func make(_ it: Item) -> Lyrics? {
        if let s = it.syncedLyrics, !s.isEmpty {
            let lines = parseLRC(s)
            if !lines.isEmpty { return Lyrics(lines: lines, synced: true, instrumental: false) }
        }
        if let p = it.plainLyrics, !p.isEmpty {
            let lines = p.components(separatedBy: .newlines).enumerated().map { LyricLine(id: $0.offset, time: nil, text: $0.element) }
            return Lyrics(lines: lines, synced: false, instrumental: false)
        }
        if it.instrumental == true { return Lyrics(lines: [], synced: false, instrumental: true) }
        return nil
    }

    /// "[01:23.45] testo" → righe ordinate per tempo (una riga può avere più tempi).
    static func parseLRC(_ s: String) -> [LyricLine] {
        let re = try! NSRegularExpression(pattern: "\\[(\\d+):(\\d+(?:[\\.:]\\d+)?)\\]")
        var out: [(Double, String)] = []
        for raw in s.components(separatedBy: .newlines) {
            let ns = raw as NSString
            let matches = re.matches(in: raw, range: NSRange(location: 0, length: ns.length))
            guard let last = matches.last else { continue }
            let text = ns.substring(from: last.range.location + last.range.length).trimmingCharacters(in: .whitespaces)
            for m in matches {
                let min = Double(ns.substring(with: m.range(at: 1))) ?? 0
                let sec = Double(ns.substring(with: m.range(at: 2)).replacingOccurrences(of: ":", with: ".")) ?? 0
                out.append((min * 60 + sec, text))
            }
        }
        return out.sorted { $0.0 < $1.0 }.enumerated().map { LyricLine(id: $0.offset, time: $0.element.0, text: $0.element.1) }
    }
}
