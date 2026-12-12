import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Disc3,
  Folder,
  LayoutGrid,
  List,
  ListMusic,
  Play,
  Plus,
  Radio,
  Search,
  Star,
  Tag,
  Users,
} from 'lucide-react';
import { PhosphorArtwork } from '@/components/crt';
import { formatDuration } from '@/lms/seekInterpolation';
import type {
  Album,
  AlbumSortOption,
  Artist,
  Favorite,
  Genre,
  Playlist,
  SearchResults,
  Track,
} from '@/lms/types';
import { useLms } from '@/state';
import { XmlBrowserSection } from './XmlBrowserSection';

type VaultSubTab =
  | 'albums'
  | 'artists'
  | 'genres'
  | 'search'
  | 'playlists'
  | 'favorites'
  | 'apps';

const ALBUM_PAGE_SIZE = 48;
const LIST_PAGE_SIZE = 80;

const SORT_OPTIONS: Array<{ value: AlbumSortOption; label: string }> = [
  { value: 'album', label: 'SORT: ALBUM' },
  { value: 'artflow', label: 'SORT: ARTIST' },
  { value: 'yearalbum', label: 'SORT: YEAR' },
  { value: 'new', label: 'SORT: NEWEST' },
  { value: 'random', label: 'SORT: RANDOM' },
];

const SUB_TABS: Array<{
  id: VaultSubTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'albums', label: 'ALBUMS', Icon: Disc3 },
  { id: 'artists', label: 'ARTISTS', Icon: Users },
  { id: 'genres', label: 'GENRES', Icon: Tag },
  { id: 'search', label: 'SEARCH', Icon: Search },
  { id: 'playlists', label: 'PLAYLISTS', Icon: ListMusic },
  { id: 'favorites', label: 'FAVORITES', Icon: Star },
  { id: 'apps', label: 'APPS / RADIO', Icon: Radio },
];

export const VaultView: React.FC = () => {
  const {
    isDemoMode,
    preferences,
    getAlbums,
    getAlbumTracks,
    getArtists,
    getGenres,
    getPlaylists,
    getPlaylistTracks,
    getFavorites,
    searchLibrary,
    queueAlbum,
    playAlbumFromTrack,
    queueArtist,
    queueGenre,
    queueTrack,
    queuePlaylist,
    playFavorite,
  } = useLms();

  const [subTab, setSubTab] = useState<VaultSubTab>('albums');

  // Shared Album Detail Drill-down (accessible from Albums, Artists, Genres, Search)
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [albumTracks, setAlbumTracks] = useState<Track[]>([]);
  const [albumTracksLoading, setAlbumTracksLoading] = useState<boolean>(false);

  // Albums tab state
  const [albums, setAlbums] = useState<Album[]>([]);
  const [albumsTotal, setAlbumsTotal] = useState<number>(0);
  const [albumSort, setAlbumSort] = useState<AlbumSortOption>('album');
  const [albumSearch, setAlbumSearch] = useState<string>('');
  const [albumLayout, setAlbumLayout] = useState<'grid' | 'list'>('grid');
  const [albumsLoading, setAlbumsLoading] = useState<boolean>(false);

  // Artists tab state
  const [artists, setArtists] = useState<Artist[]>([]);
  const [artistsTotal, setArtistsTotal] = useState<number>(0);
  const [artistFilter, setArtistFilter] = useState<string>('');
  const [artistsLoading, setArtistsLoading] = useState<boolean>(false);
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [artistAlbums, setArtistAlbums] = useState<Album[]>([]);
  const [artistAlbumsLoading, setArtistAlbumsLoading] = useState<boolean>(false);

  // Genres tab state
  const [genres, setGenres] = useState<Genre[]>([]);
  const [genresTotal, setGenresTotal] = useState<number>(0);
  const [genresLoading, setGenresLoading] = useState<boolean>(false);
  const [selectedGenre, setSelectedGenre] = useState<Genre | null>(null);
  const [genreAlbums, setGenreAlbums] = useState<Album[]>([]);
  const [genreAlbumsLoading, setGenreAlbumsLoading] = useState<boolean>(false);

  // Search tab state
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);

  // Playlists tab state
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState<boolean>(false);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistTracksLoading, setPlaylistTracksLoading] = useState<boolean>(false);

  // Favorites tab state
  const [favBreadcrumbs, setFavBreadcrumbs] = useState<Array<{ id: string; name: string }>>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [favoritesLoading, setFavoritesLoading] = useState<boolean>(false);

  // Reset drill-downs if user switches Live <-> Demo mode
  useEffect(() => {
    setSelectedAlbum(null);
    setSelectedArtist(null);
    setSelectedGenre(null);
    setSelectedPlaylist(null);
    setFavBreadcrumbs([]);
  }, [isDemoMode]);

  // Open Album Detail
  const openAlbumDetail = useCallback(
    async (album: Album) => {
      setSelectedAlbum(album);
      setAlbumTracks([]);
      setAlbumTracksLoading(true);
      try {
        const tracks = await getAlbumTracks(album.id);
        setAlbumTracks(tracks);
      } finally {
        setAlbumTracksLoading(false);
      }
    },
    [getAlbumTracks],
  );

  // --- Albums Fetch ---
  const fetchAlbumsPage = useCallback(
    async (start: number, append: boolean) => {
      setAlbumsLoading(true);
      try {
        const res = await getAlbums({
          start,
          limit: ALBUM_PAGE_SIZE,
          sort: albumSort,
          search: albumSearch.trim() || undefined,
        });
        setAlbums((prev) => (append ? [...prev, ...res.items] : res.items));
        setAlbumsTotal(res.total);
      } finally {
        setAlbumsLoading(false);
      }
    },
    [albumSearch, albumSort, getAlbums],
  );

  useEffect(() => {
    if (subTab !== 'albums') return;
    const timer = window.setTimeout(() => {
      void fetchAlbumsPage(0, false);
    }, albumSearch.trim() ? 240 : 0);
    return () => window.clearTimeout(timer);
  }, [subTab, albumSort, albumSearch, fetchAlbumsPage, isDemoMode]);

  // --- Artists Fetch ---
  const fetchArtistsPage = useCallback(
    async (start: number, append: boolean) => {
      setArtistsLoading(true);
      try {
        const res = await getArtists(start, LIST_PAGE_SIZE, artistFilter.trim() || undefined);
        setArtists((prev) => (append ? [...prev, ...res.items] : res.items));
        setArtistsTotal(res.total);
      } finally {
        setArtistsLoading(false);
      }
    },
    [artistFilter, getArtists],
  );

  useEffect(() => {
    if (subTab !== 'artists' || selectedArtist) return;
    const timer = window.setTimeout(() => {
      void fetchArtistsPage(0, false);
    }, artistFilter.trim() ? 240 : 0);
    return () => window.clearTimeout(timer);
  }, [subTab, selectedArtist, artistFilter, fetchArtistsPage, isDemoMode]);

  const openArtistDetail = async (artist: Artist) => {
    setSelectedArtist(artist);
    setArtistAlbums([]);
    setArtistAlbumsLoading(true);
    try {
      const res = await getAlbums({
        artistId: artist.id,
        sort: 'yearalbum',
        limit: 100,
      });
      setArtistAlbums(res.items);
    } finally {
      setArtistAlbumsLoading(false);
    }
  };

  // --- Genres Fetch ---
  useEffect(() => {
    if (subTab !== 'genres' || selectedGenre) return;
    let cancelled = false;
    setGenresLoading(true);
    void getGenres(0, 200)
      .then((res) => {
        if (cancelled) return;
        setGenres(res.items);
        setGenresTotal(res.total);
      })
      .finally(() => {
        if (!cancelled) setGenresLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, selectedGenre, getGenres, isDemoMode]);

  const openGenreDetail = async (genre: Genre) => {
    setSelectedGenre(genre);
    setGenreAlbums([]);
    setGenreAlbumsLoading(true);
    try {
      const res = await getAlbums({
        genreId: genre.id,
        sort: 'album',
        limit: 100,
      });
      setGenreAlbums(res.items);
    } finally {
      setGenreAlbumsLoading(false);
    }
  };

  // --- Search Fetch (debounced + immediate submit) ---
  const executeSearch = useCallback(
    async (query: string) => {
      const cleaned = query.trim();
      if (!cleaned) {
        setSearchResults(null);
        return;
      }
      setSearchLoading(true);
      try {
        const res = await searchLibrary(cleaned, 30);
        setSearchResults(res);
      } finally {
        setSearchLoading(false);
      }
    },
    [searchLibrary],
  );

  useEffect(() => {
    if (subTab !== 'search') return;
    const cleaned = searchInput.trim();
    if (!cleaned) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void executeSearch(cleaned);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [subTab, searchInput, executeSearch]);

  // --- Playlists Fetch ---
  useEffect(() => {
    if (subTab !== 'playlists' || selectedPlaylist) return;
    let cancelled = false;
    setPlaylistsLoading(true);
    void getPlaylists(0, 100)
      .then((res) => {
        if (!cancelled) setPlaylists(res.items);
      })
      .finally(() => {
        if (!cancelled) setPlaylistsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, selectedPlaylist, getPlaylists, isDemoMode]);

  const openPlaylistDetail = async (playlist: Playlist) => {
    setSelectedPlaylist(playlist);
    setPlaylistTracks([]);
    setPlaylistTracksLoading(true);
    try {
      const tracks = await getPlaylistTracks(playlist.id);
      setPlaylistTracks(tracks);
    } finally {
      setPlaylistTracksLoading(false);
    }
  };

  // --- Favorites Fetch ---
  const currentFavFolderId =
    favBreadcrumbs.length > 0 ? favBreadcrumbs[favBreadcrumbs.length - 1].id : undefined;

  useEffect(() => {
    if (subTab !== 'favorites') return;
    let cancelled = false;
    setFavoritesLoading(true);
    void getFavorites(currentFavFolderId)
      .then((items) => {
        if (!cancelled) setFavorites(items);
      })
      .finally(() => {
        if (!cancelled) setFavoritesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, currentFavFolderId, getFavorites, isDemoMode]);

  const switchSubTab = (next: VaultSubTab) => {
    setSubTab(next);
    setSelectedAlbum(null);
  };

  return (
    <div className="space-y-4">
      {/* Vault Sub-Navigation Bar */}
      <section className="muthur-panel p-3" aria-label="Music Vault Categories">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Vault sections">
            {SUB_TABS.map(({ id, label, Icon }) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => switchSubTab(id)}
                  className={`muthur-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold tracking-wider uppercase ${
                    active ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden={true} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Vault Content Area */}
      <section className="muthur-panel p-4" aria-label="Vault Content">
        {selectedAlbum ? (
          /* Shared Album Detail Drill-Down */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2.5">
              <button
                type="button"
                onClick={() => setSelectedAlbum(null)}
                className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold uppercase"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
                [BACK TO VAULT]
              </button>
              <span className="text-[11px] tracking-widest text-[#52B872] uppercase">
                ALBUM ARCHIVE // CLICK ANY TRACK TO LOAD ALBUM FROM TRACK N
              </span>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row">
              <div className="w-40 shrink-0 sm:w-44">
                <PhosphorArtwork
                  src={selectedAlbum.artworkUrl}
                  alt={`${selectedAlbum.title} album cover`}
                  phosphorTint={preferences.phosphorArt}
                  showBadge={selectedAlbum.year ? String(selectedAlbum.year) : undefined}
                  className="w-full"
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold tracking-[0.2em] text-[#52B872] uppercase">
                    AUDIO RECORD FILE
                  </div>
                  <h1 className="break-words font-display text-xl font-bold tracking-wide text-[#9EF7B8]">
                    {selectedAlbum.title}
                  </h1>
                  <div className="text-sm font-semibold text-[#33FF66]">
                    {selectedAlbum.artist}
                  </div>
                  <div className="text-xs tabular-nums text-[#52B872]">
                    {[
                      selectedAlbum.year ? String(selectedAlbum.year) : null,
                      `${albumTracks.length || selectedAlbum.trackCount || 0} TRACKS`,
                      albumTracks[0]?.telemetry.codec && albumTracks[0].telemetry.codec !== '---'
                        ? albumTracks[0].telemetry.summary
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' // ')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void queueAlbum(selectedAlbum.id, 'load')}
                    className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold uppercase"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden={true} />
                    [PLAY ALBUM]
                  </button>
                  <button
                    type="button"
                    onClick={() => void queueAlbum(selectedAlbum.id, 'insert')}
                    className="muthur-btn muthur-btn-amber inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
                  >
                    [PLAY NEXT]
                  </button>
                  <button
                    type="button"
                    onClick={() => void queueAlbum(selectedAlbum.id, 'add')}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden={true} />
                    [ADD TO QUEUE]
                  </button>
                </div>
              </div>
            </div>

            {albumTracksLoading ? (
              <div className="py-8 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                READING TRACK INDEX...
              </div>
            ) : albumTracks.length === 0 ? (
              <div className="border border-dashed border-[#1C5C31]/60 py-8 text-center text-xs text-[#52B872]">
                No tracks returned for this album.
              </div>
            ) : (
              <ol className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                {albumTracks.map((track, idx) => (
                  <li
                    key={`${track.id}-${idx}`}
                    className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs transition-colors hover:bg-[#07160D] sm:flex-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => void playAlbumFromTrack(selectedAlbum.id, idx)}
                      className="group flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33FF66]"
                    >
                      <span className="w-7 shrink-0 text-right font-semibold tabular-nums text-[#4E8A62] group-hover:text-[#33FF66]">
                        {String(track.trackNumber ?? idx + 1).padStart(2, '0')}
                      </span>
                      <Play
                        className="h-3 w-3 shrink-0 text-[#52B872] opacity-70 group-hover:text-[#33FF66] group-hover:opacity-100"
                        aria-hidden={true}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-[#9EF7B8] group-hover:text-[#33FF66]">
                          {track.title}
                        </div>
                        {track.artist && track.artist !== selectedAlbum.artist && (
                          <div className="truncate text-[11px] text-[#52B872]">{track.artist}</div>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                      {track.telemetry.codec !== '---' && (
                        <span className="hidden border border-[#1C5C31]/60 bg-[#050D08] px-1.5 py-0.5 text-[10px] text-[#52B872] md:inline">
                          {track.telemetry.codec}
                        </span>
                      )}
                      <span className="w-11 text-right text-[#52B872]">
                        {formatDuration(track.duration)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void queueTrack(track.id, 'insert')}
                        className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] font-semibold uppercase"
                        title={`Play "${track.title}" next`}
                      >
                        +NEXT
                      </button>
                      <button
                        type="button"
                        onClick={() => void queueTrack(track.id, 'add')}
                        className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] font-semibold uppercase"
                        title={`Add "${track.title}" to queue`}
                      >
                        +ADD
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : subTab === 'albums' ? (
          /* ALBUMS TAB */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <label htmlFor="muthur-album-filter" className="sr-only">
                  Filter albums
                </label>
                <input
                  id="muthur-album-filter"
                  type="search"
                  value={albumSearch}
                  onChange={(e) => setAlbumSearch(e.target.value)}
                  placeholder="FILTER ALBUMS..."
                  className="muthur-input min-w-[10rem] flex-1 px-2.5 py-1.5 text-xs sm:max-w-xs"
                />
                <label htmlFor="muthur-album-sort" className="sr-only">
                  Sort albums
                </label>
                <select
                  id="muthur-album-sort"
                  value={albumSort}
                  onChange={(e) => setAlbumSort(e.target.value as AlbumSortOption)}
                  className="muthur-input px-2.5 py-1.5 text-xs font-semibold uppercase"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#52B872]">
                <span className="tabular-nums">
                  {albums.length} / {albumsTotal} ALBUMS
                </span>
                <div className="flex items-center gap-1" role="group" aria-label="Album layout">
                  <button
                    type="button"
                    aria-label="Grid layout"
                    aria-pressed={albumLayout === 'grid'}
                    onClick={() => setAlbumLayout('grid')}
                    className={`muthur-btn flex h-8 w-8 items-center justify-center p-0 ${
                      albumLayout === 'grid' ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden={true} />
                  </button>
                  <button
                    type="button"
                    aria-label="List layout"
                    aria-pressed={albumLayout === 'list'}
                    onClick={() => setAlbumLayout('list')}
                    className={`muthur-btn flex h-8 w-8 items-center justify-center p-0 ${
                      albumLayout === 'list' ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden={true} />
                  </button>
                </div>
              </div>
            </div>

            {albumsLoading && albums.length === 0 ? (
              <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                SCANNING ALBUM CATALOG...
              </div>
            ) : albums.length === 0 ? (
              <div className="border border-dashed border-[#1C5C31]/60 py-10 text-center text-xs text-[#52B872]">
                No albums matched your filter.
              </div>
            ) : (
              <AlbumCollection
                albums={albums}
                layout={albumLayout}
                phosphorTint={preferences.phosphorArt}
                onOpenAlbum={(alb) => void openAlbumDetail(alb)}
                onPlayAlbum={(id) => void queueAlbum(id, 'load')}
                onAddAlbum={(id) => void queueAlbum(id, 'add')}
              />
            )}

            {albums.length < albumsTotal && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  disabled={albumsLoading}
                  onClick={() => void fetchAlbumsPage(albums.length, true)}
                  className="muthur-btn muthur-btn-ghost px-4 py-1.5 text-xs font-semibold uppercase"
                >
                  {albumsLoading
                    ? 'LOADING...'
                    : `[LOAD MORE ALBUMS (${albumsTotal - albums.length} REMAINING)]`}
                </button>
              </div>
            )}
          </div>
        ) : subTab === 'artists' ? (
          /* ARTISTS TAB */
          selectedArtist ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedArtist(null)}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
                    ARTISTS
                  </button>
                  <h2 className="font-display text-base font-bold text-[#33FF66]">
                    {selectedArtist.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void queueArtist(selectedArtist.id, 'load')}
                    className="muthur-btn muthur-btn-primary inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold uppercase"
                  >
                    <Play className="h-3 w-3" aria-hidden={true} />
                    PLAY ALL
                  </button>
                  <button
                    type="button"
                    onClick={() => void queueArtist(selectedArtist.id, 'add')}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <Plus className="h-3 w-3" aria-hidden={true} />
                    QUEUE ALL
                  </button>
                </div>
              </div>

              {artistAlbumsLoading ? (
                <div className="py-8 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  LOADING ARTIST DISCOGRAPHY...
                </div>
              ) : (
                <AlbumCollection
                  albums={artistAlbums}
                  layout="grid"
                  phosphorTint={preferences.phosphorArt}
                  onOpenAlbum={(alb) => void openAlbumDetail(alb)}
                  onPlayAlbum={(id) => void queueAlbum(id, 'load')}
                  onAddAlbum={(id) => void queueAlbum(id, 'add')}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="muthur-artist-filter" className="sr-only">
                  Filter artists
                </label>
                <input
                  id="muthur-artist-filter"
                  type="search"
                  value={artistFilter}
                  onChange={(e) => setArtistFilter(e.target.value)}
                  placeholder="FILTER ARTISTS..."
                  className="muthur-input min-w-[11rem] flex-1 px-2.5 py-1.5 text-xs sm:max-w-xs"
                />
                <span className="text-xs tabular-nums text-[#52B872]">
                  {artists.length} / {artistsTotal} ARTISTS
                </span>
              </div>

              {artistsLoading && artists.length === 0 ? (
                <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  INDEXING ARTISTS...
                </div>
              ) : (
                <ul className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                  {artists.map((artist) => (
                    <li
                      key={artist.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#07160D]"
                    >
                      <button
                        type="button"
                        onClick={() => void openArtistDetail(artist)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left font-semibold text-[#9EF7B8] hover:text-[#33FF66] focus-visible:outline-2 focus-visible:outline-[#33FF66]"
                      >
                        <Users className="h-3.5 w-3.5 shrink-0 text-[#52B872]" aria-hidden={true} />
                        <span className="truncate">{artist.name}</span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#4E8A62]" aria-hidden={true} />
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void queueArtist(artist.id, 'load')}
                          className="muthur-btn muthur-btn-primary px-2 py-1 text-[10px] font-semibold uppercase"
                        >
                          PLAY
                        </button>
                        <button
                          type="button"
                          onClick={() => void queueArtist(artist.id, 'add')}
                          className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
                        >
                          +ADD
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {artists.length < artistsTotal && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={artistsLoading}
                    onClick={() => void fetchArtistsPage(artists.length, true)}
                    className="muthur-btn muthur-btn-ghost px-4 py-1.5 text-xs font-semibold uppercase"
                  >
                    {artistsLoading ? 'LOADING...' : '[LOAD MORE ARTISTS]'}
                  </button>
                </div>
              )}
            </div>
          )
        ) : subTab === 'genres' ? (
          /* GENRES TAB */
          selectedGenre ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedGenre(null)}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
                    GENRES
                  </button>
                  <h2 className="font-display text-base font-bold text-[#33FF66]">
                    {selectedGenre.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void queueGenre(selectedGenre.id, 'load')}
                    className="muthur-btn muthur-btn-primary inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold uppercase"
                  >
                    <Play className="h-3 w-3" aria-hidden={true} />
                    PLAY GENRE
                  </button>
                  <button
                    type="button"
                    onClick={() => void queueGenre(selectedGenre.id, 'add')}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <Plus className="h-3 w-3" aria-hidden={true} />
                    QUEUE GENRE
                  </button>
                </div>
              </div>

              {genreAlbumsLoading ? (
                <div className="py-8 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  FILTERING GENRE CATALOG...
                </div>
              ) : (
                <AlbumCollection
                  albums={genreAlbums}
                  layout="grid"
                  phosphorTint={preferences.phosphorArt}
                  onOpenAlbum={(alb) => void openAlbumDetail(alb)}
                  onPlayAlbum={(id) => void queueAlbum(id, 'load')}
                  onAddAlbum={(id) => void queueAlbum(id, 'add')}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs tabular-nums text-[#52B872]">
                {genres.length} / {genresTotal} GENRE CLASSIFICATIONS
              </div>
              {genresLoading ? (
                <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  LOADING GENRES...
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {genres.map((genre) => (
                    <div
                      key={genre.id}
                      className="flex items-center justify-between gap-2 border border-[#1C5C31]/70 bg-[#030805] px-3 py-2 text-xs hover:border-[#33FF66]"
                    >
                      <button
                        type="button"
                        onClick={() => void openGenreDetail(genre)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left font-semibold text-[#9EF7B8] hover:text-[#33FF66] focus-visible:outline-2 focus-visible:outline-[#33FF66]"
                      >
                        <Tag className="h-3.5 w-3.5 shrink-0 text-[#52B872]" aria-hidden={true} />
                        <span className="truncate">{genre.name}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void queueGenre(genre.id, 'load')}
                          className="muthur-btn muthur-btn-primary px-2 py-0.5 text-[10px] font-semibold uppercase"
                        >
                          PLAY
                        </button>
                        <button
                          type="button"
                          onClick={() => void queueGenre(genre.id, 'add')}
                          className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] font-semibold uppercase"
                        >
                          +ADD
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        ) : subTab === 'search' ? (
          /* SEARCH TAB */
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSearch(searchInput);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <label htmlFor="muthur-vault-search" className="sr-only">
                Search library tracks, albums, and artists
              </label>
              <input
                id="muthur-vault-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="QUERY TRACKS, ALBUMS, ARTISTS, PLAYLISTS..."
                className="muthur-input min-w-[12rem] flex-1 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={!searchInput.trim() || searchLoading}
                className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold uppercase"
              >
                <Search className="h-3.5 w-3.5" aria-hidden={true} />
                [QUERY]
              </button>
            </form>

            {searchLoading ? (
              <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                SEARCHING LIBRARY DATABASE...
              </div>
            ) : !searchResults ? (
              <div className="border border-dashed border-[#1C5C31]/60 py-10 text-center text-xs text-[#52B872]">
                Enter a keyword to search across tracks, albums, artists, and playlists.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Matching Albums */}
                {searchResults.albums.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                      ALBUMS ({searchResults.albums.length})
                    </h2>
                    <AlbumCollection
                      albums={searchResults.albums}
                      layout="grid"
                      phosphorTint={preferences.phosphorArt}
                      onOpenAlbum={(alb) => void openAlbumDetail(alb)}
                      onPlayAlbum={(id) => void queueAlbum(id, 'load')}
                      onAddAlbum={(id) => void queueAlbum(id, 'add')}
                    />
                  </div>
                )}

                {/* Matching Artists */}
                {searchResults.artists.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                      ARTISTS ({searchResults.artists.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {searchResults.artists.map((artist) => (
                        <div
                          key={artist.id}
                          className="flex items-center justify-between gap-2 border border-[#1C5C31]/70 bg-[#030805] px-3 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSubTab('artists');
                              void openArtistDetail(artist);
                            }}
                            className="truncate text-left font-semibold text-[#9EF7B8] hover:text-[#33FF66]"
                          >
                            {artist.name}
                          </button>
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              onClick={() => void queueArtist(artist.id, 'load')}
                              className="muthur-btn muthur-btn-primary px-2 py-0.5 text-[10px] uppercase"
                            >
                              PLAY
                            </button>
                            <button
                              type="button"
                              onClick={() => void queueArtist(artist.id, 'add')}
                              className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] uppercase"
                            >
                              +ADD
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Matching Tracks */}
                {searchResults.tracks.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                      TRACKS ({searchResults.tracks.length})
                    </h2>
                    <ul className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                      {searchResults.tracks.map((track) => (
                        <li
                          key={track.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#07160D]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-[#9EF7B8]">
                              {track.title}
                            </div>
                            <div className="truncate text-[11px] text-[#52B872]">
                              {track.artist}
                              {track.album ? ` // ${track.album}` : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="tabular-nums text-[11px] text-[#52B872]">
                              {formatDuration(track.duration)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void queueTrack(track.id, 'load')}
                              className="muthur-btn muthur-btn-primary px-2 py-0.5 text-[10px] uppercase"
                            >
                              PLAY
                            </button>
                            <button
                              type="button"
                              onClick={() => void queueTrack(track.id, 'insert')}
                              className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] uppercase"
                            >
                              +NEXT
                            </button>
                            <button
                              type="button"
                              onClick={() => void queueTrack(track.id, 'add')}
                              className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] uppercase"
                            >
                              +ADD
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {searchResults.albums.length === 0 &&
                  searchResults.artists.length === 0 &&
                  searchResults.tracks.length === 0 &&
                  searchResults.playlists.length === 0 && (
                    <div className="border border-dashed border-[#1C5C31]/60 py-8 text-center text-xs text-[#52B872]">
                      Zero records matched &ldquo;{searchInput.trim()}&rdquo;.
                    </div>
                  )}
              </div>
            )}
          </div>
        ) : subTab === 'playlists' ? (
          /* PLAYLISTS TAB */
          selectedPlaylist ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylist(null)}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
                    PLAYLISTS
                  </button>
                  <h2 className="font-display text-base font-bold text-[#33FF66]">
                    {selectedPlaylist.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void queuePlaylist(selectedPlaylist.id, 'load')}
                    className="muthur-btn muthur-btn-primary inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold uppercase"
                  >
                    <Play className="h-3 w-3" aria-hidden={true} />
                    PLAY PLAYLIST
                  </button>
                  <button
                    type="button"
                    onClick={() => void queuePlaylist(selectedPlaylist.id, 'add')}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold uppercase"
                  >
                    <Plus className="h-3 w-3" aria-hidden={true} />
                    ADD TO QUEUE
                  </button>
                </div>
              </div>

              {playlistTracksLoading ? (
                <div className="py-8 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  LOADING PLAYLIST TRACKS...
                </div>
              ) : (
                <ol className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                  {playlistTracks.map((track, idx) => (
                    <li
                      key={`${track.id}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#07160D]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="w-7 shrink-0 text-right tabular-nums text-[#4E8A62]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-[#9EF7B8]">
                            {track.title}
                          </div>
                          <div className="truncate text-[11px] text-[#52B872]">
                            {track.artist}
                            {track.album ? ` // ${track.album}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="tabular-nums text-[11px] text-[#52B872]">
                          {formatDuration(track.duration)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void queueTrack(track.id, 'load')}
                          className="muthur-btn muthur-btn-primary px-2 py-0.5 text-[10px] uppercase"
                        >
                          PLAY
                        </button>
                        <button
                          type="button"
                          onClick={() => void queueTrack(track.id, 'add')}
                          className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] uppercase"
                        >
                          +ADD
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {playlistsLoading ? (
                <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                  READING SAVED PLAYLISTS...
                </div>
              ) : playlists.length === 0 ? (
                <div className="border border-dashed border-[#1C5C31]/60 py-10 text-center text-xs text-[#52B872]">
                  No saved playlists found on server.
                </div>
              ) : (
                <ul className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                  {playlists.map((pl) => (
                    <li
                      key={pl.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-[#07160D]"
                    >
                      <button
                        type="button"
                        onClick={() => void openPlaylistDetail(pl)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-[#33FF66]"
                      >
                        <ListMusic className="h-4 w-4 shrink-0 text-[#33FF66]" aria-hidden={true} />
                        <span className="truncate font-semibold text-[#9EF7B8] hover:text-[#33FF66]">
                          {pl.name}
                        </span>
                        {pl.trackCount !== undefined && (
                          <span className="shrink-0 text-[11px] tabular-nums text-[#52B872]">
                            ({pl.trackCount})
                          </span>
                        )}
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void queuePlaylist(pl.id, 'load')}
                          className="muthur-btn muthur-btn-primary px-2.5 py-1 text-[10px] font-semibold uppercase"
                        >
                          PLAY
                        </button>
                        <button
                          type="button"
                          onClick={() => void queuePlaylist(pl.id, 'add')}
                          className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
                        >
                          +ADD
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        ) : subTab === 'favorites' ? (
          /* FAVORITES TAB (with nested folder breadcrumbs) */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1 border border-[#1C5C31]/70 bg-[#030805] px-3 py-2 text-xs">
              {favBreadcrumbs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFavBreadcrumbs((prev) => prev.slice(0, -1))}
                  className="muthur-btn muthur-btn-ghost mr-1 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold uppercase"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
                  BACK
                </button>
              )}
              <button
                type="button"
                onClick={() => setFavBreadcrumbs([])}
                className={`px-1.5 py-0.5 font-semibold uppercase ${
                  favBreadcrumbs.length === 0 ? 'text-[#33FF66]' : 'text-[#52B872] hover:text-[#9EF7B8]'
                }`}
              >
                FAVORITES
              </button>
              {favBreadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  <ChevronRight className="h-3.5 w-3.5 text-[#4E8A62]" aria-hidden={true} />
                  <button
                    type="button"
                    onClick={() => setFavBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                    className={`px-1.5 py-0.5 font-semibold uppercase ${
                      idx === favBreadcrumbs.length - 1
                        ? 'text-[#33FF66]'
                        : 'text-[#52B872] hover:text-[#9EF7B8]'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            {favoritesLoading ? (
              <div className="py-10 text-center text-xs tracking-widest text-[#33FF66] uppercase">
                LOADING FAVORITES...
              </div>
            ) : favorites.length === 0 ? (
              <div className="border border-dashed border-[#1C5C31]/60 py-10 text-center text-xs text-[#52B872]">
                No favorites in this directory.
              </div>
            ) : (
              <ul className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
                {favorites.map((fav) => (
                  <li
                    key={fav.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#07160D]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (fav.hasItems) {
                          setFavBreadcrumbs((prev) => [...prev, { id: fav.id, name: fav.name }]);
                        } else {
                          void playFavorite(fav.id, 'load');
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-[#33FF66]"
                    >
                      {fav.hasItems ? (
                        <Folder className="h-4 w-4 shrink-0 text-[#FFB000]" aria-hidden={true} />
                      ) : (
                        <Star className="h-4 w-4 shrink-0 text-[#33FF66]" aria-hidden={true} />
                      )}
                      <span className="truncate font-semibold text-[#9EF7B8] hover:text-[#33FF66]">
                        {fav.name}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {fav.hasItems ? (
                        <button
                          type="button"
                          onClick={() =>
                            setFavBreadcrumbs((prev) => [...prev, { id: fav.id, name: fav.name }])
                          }
                          className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase"
                        >
                          OPEN
                          <ChevronRight className="h-3 w-3" aria-hidden={true} />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void playFavorite(fav.id, 'load')}
                            className="muthur-btn muthur-btn-primary px-2.5 py-1 text-[10px] font-semibold uppercase"
                          >
                            PLAY
                          </button>
                          <button
                            type="button"
                            onClick={() => void playFavorite(fav.id, 'add')}
                            className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
                          >
                            +ADD
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          /* APPS / RADIO (XMLBrowser) TAB */
          <XmlBrowserSection />
        )}
      </section>
    </div>
  );
};

interface AlbumCollectionProps {
  albums: Album[];
  layout: 'grid' | 'list';
  phosphorTint: boolean;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (albumId: string) => void;
  onAddAlbum: (albumId: string) => void;
}

const AlbumCollection: React.FC<AlbumCollectionProps> = ({
  albums,
  layout,
  phosphorTint,
  onOpenAlbum,
  onPlayAlbum,
  onAddAlbum,
}) => {
  if (layout === 'list') {
    return (
      <ul className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/70 bg-[#030805]">
        {albums.map((album) => (
          <li
            key={album.id}
            className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[#07160D]"
          >
            <button
              type="button"
              onClick={() => onOpenAlbum(album)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-[#33FF66]"
            >
              <div className="h-10 w-10 shrink-0">
                <PhosphorArtwork
                  src={album.artworkUrl}
                  alt={`${album.title} cover`}
                  phosphorTint={phosphorTint}
                  className="h-full w-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-[#9EF7B8]">{album.title}</div>
                <div className="truncate text-[11px] text-[#52B872]">
                  {album.artist}
                  {album.year ? ` · ${album.year}` : ''}
                </div>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onPlayAlbum(album.id)}
                className="muthur-btn muthur-btn-primary px-2.5 py-1 text-[10px] font-semibold uppercase"
              >
                PLAY
              </button>
              <button
                type="button"
                onClick={() => onAddAlbum(album.id)}
                className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
              >
                +ADD
              </button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {albums.map((album) => (
        <article
          key={album.id}
          className="group flex flex-col justify-between border border-[#1C5C31]/70 bg-[#030805] p-2 transition-colors hover:border-[#33FF66]"
        >
          <button
            type="button"
            onClick={() => onOpenAlbum(album)}
            className="flex flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33FF66]"
          >
            <PhosphorArtwork
              src={album.artworkUrl}
              alt={`${album.title} album cover`}
              phosphorTint={phosphorTint}
              showBadge={album.year ? String(album.year) : undefined}
              className="w-full"
            />
            <div className="mt-2 min-w-0">
              <div className="truncate font-display text-xs font-bold text-[#9EF7B8] group-hover:text-[#33FF66]">
                {album.title}
              </div>
              <div className="truncate text-[11px] text-[#52B872]">{album.artist}</div>
            </div>
          </button>

          <div className="mt-2 flex items-center gap-1 border-t border-[#1C5C31]/50 pt-2">
            <button
              type="button"
              onClick={() => onPlayAlbum(album.id)}
              className="muthur-btn muthur-btn-primary flex-1 py-1 text-[10px] font-semibold uppercase"
            >
              PLAY
            </button>
            <button
              type="button"
              onClick={() => onAddAlbum(album.id)}
              className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
              title={`Add "${album.title}" to queue`}
            >
              +ADD
            </button>
          </div>
        </article>
      ))}
    </div>
  );
};
