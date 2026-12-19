import SwiftUI

// Pagina dell'artista completa, come nella versione per Windows:
// "Tutti i brani" carica l'elenco intero e album e singoli compaiono tutti, senza "Vedi tutti".

extension Innertube {
    /// Tutti gli elementi dietro un "Vedi tutti" (con le pagine successive), senza doppioni.
    func fullItems(_ target: BrowseTarget, maxPages: Int = 6) async throws -> [BrowseItem] {
        let page = try await browse(target)
        var items = page.sections.flatMap(\.items)
        var cont = page.continuation
        var pages = 0
        while let c = cont, pages < maxPages {
            pages += 1
            guard let more = try? await browseMore(c) else { break }
            items += more.sections.flatMap(\.items)
            cont = more.continuation
        }
        var seen = Set<String>()
        return items.filter { seen.insert($0.id).inserted }
    }

    /// Tutti i brani di un artista: la playlist "Brani" completa (anche centinaia di brani).
    func allArtistTracks(_ page: BrowsePage) async throws -> [Track] {
        guard let songs = page.sections.first(where: { !$0.isCarousel && !$0.tracks.isEmpty }),
              let more = songs.more else { return page.allTracks }
        let items = try await fullItems(more, maxPages: 20)
        let tracks = items.compactMap { item -> Track? in
            if case .track(let t) = item { return t }
            return nil
        }
        return tracks.isEmpty ? page.allTracks : tracks
    }
}

/// Sezioni della pagina di un artista. Con `onlyMusic` (nella ricerca) mostra solo brani, album e singoli;
/// `prefix` aggiunge " di <artista>" ai titoli.
struct ArtistSectionsView: View {
    let page: BrowsePage
    var prefix: String = ""
    var onlyMusic = false

    @EnvironmentObject private var player: PlayerManager
    @State private var allTracks: [Track]?
    @State private var loadingAll = false
    @State private var expanded: [UUID: [BrowseItem]] = [:]

    var body: some View {
        ForEach(page.sections) { s in
            if isSongs(s) {
                songsSection(s)
            } else if isDiscography(s) {
                discographySection(s)
            } else if !onlyMusic {
                SectionView(section: renamed(s), isSearch: false)
            }
        }
    }

    private func isSongs(_ s: BrowseSection) -> Bool {
        !s.isCarousel && !s.items.isEmpty && s.tracks.count == s.items.count
    }

    private func isDiscography(_ s: BrowseSection) -> Bool {
        s.items.contains { item in
            if case .collection(let c) = item { return c.kind == .album }
            return false
        }
    }

    private func renamed(_ s: BrowseSection) -> BrowseSection {
        var x = s
        if !x.title.isEmpty { x.title += prefix }
        return x
    }

    // MARK: - Brani

    private func songsSection(_ s: BrowseSection) -> some View {
        let list = allTracks ?? Array(s.tracks.prefix(5))
        return Section {
            ForEach(Array(list.enumerated()), id: \.offset) { i, t in
                TrackRow(track: t) { player.play(list, startAt: i) }
            }
        } header: {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text((s.title.isEmpty ? "Brani popolari" : s.title) + prefix)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.primary)
                if let all = allTracks {
                    Text("\(all.count)").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                }
                Spacer()
                if allTracks == nil {
                    Button(loadingAll ? "Caricamento…" : "Tutti i brani") {
                        Task { await loadAll() }
                    }
                    .font(.subheadline)
                    .disabled(loadingAll)
                }
            }
            .textCase(nil)
        }
    }

    private func loadAll() async {
        loadingAll = true
        defer { loadingAll = false }
        if let all = try? await Innertube.shared.allArtistTracks(page) { allTracks = all }
    }

    // MARK: - Album e singoli: tutti, in griglia

    private func discographySection(_ s: BrowseSection) -> some View {
        let full = expanded[s.id]
        return Section {
            Group {
                if let full {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 14)], alignment: .leading, spacing: 18) {
                        ForEach(full) { item in
                            CarouselCard(item: item, siblings: [])
                        }
                    }
                    .padding(.horizontal, 16)
                } else {
                    ScrollView(.horizontal, showsIndicators: false) {
                        LazyHStack(alignment: .top, spacing: 14) {
                            ForEach(s.items) { item in
                                CarouselCard(item: item, siblings: [])
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 8, trailing: 0))
            .listRowSeparator(.hidden)
            .task(id: s.id) {
                guard expanded[s.id] == nil, let more = s.more else { return }
                if let items = try? await Innertube.shared.fullItems(more), items.count > s.items.count {
                    expanded[s.id] = items
                }
            }
        } header: {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(s.title + prefix)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.primary)
                if let full {
                    Text("\(full.count)").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                }
                Spacer()
            }
            .textCase(nil)
        }
    }
}
