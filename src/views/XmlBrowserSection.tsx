import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  FolderOpen,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import { PhosphorArtwork } from '@/components/crt';
import type { XmlBrowserActionKind, XmlBrowserItem, XmlBrowserPage } from '@/lms/types';
import { useLms } from '@/state';

interface XmlStackEntry {
  label: string;
  page: XmlBrowserPage;
}

const PAGE_SIZE = 100;

export const XmlBrowserSection: React.FC = () => {
  const {
    activePlayerId,
    isDemoMode,
    preferences,
    getAppsAndRadios,
    browseXmlBrowser,
    executeXmlBrowserAction,
    isFavoriteUrl,
    toggleFavorite,
    triggerFoley,
  } = useLms();

  const [rootItems, setRootItems] = useState<XmlBrowserItem[]>([]);
  const [stack, setStack] = useState<XmlStackEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [searchDrafts, setSearchDrafts] = useState<Record<string, string>>({});
  const reqSeqRef = useRef<number>(0);

  const loadRoot = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const items = await getAppsAndRadios();
      if (seq !== reqSeqRef.current) return;
      setRootItems(items);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [getAppsAndRadios]);

  useEffect(() => {
    reqSeqRef.current += 1;
    setStack([]);
    setSearchDrafts({});
    void loadRoot();
  }, [loadRoot, isDemoMode, activePlayerId]);

  const currentEntry = stack.length > 0 ? stack[stack.length - 1] : null;
  const currentPage = currentEntry?.page ?? null;

  const openRootPlugin = async (item: XmlBrowserItem) => {
    triggerFoley('tab');
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await browseXmlBrowser(item.cmd, { start: 0, limit: PAGE_SIZE });
      if (seq !== reqSeqRef.current) return;
      setStack([{ label: item.name, page }]);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const openChildItem = async (item: XmlBrowserItem, searchTerm?: string) => {
    triggerFoley('tab');
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const maybePage = await executeXmlBrowserAction(item, 'go', searchTerm);
      if (seq !== reqSeqRef.current) return;
      if (maybePage) {
        const label = searchTerm ? `${item.name}: "${searchTerm}"` : item.name;
        setStack((prev) => [...prev, { label, page: maybePage }]);
      }
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const runAudioAction = async (item: XmlBrowserItem, action: XmlBrowserActionKind) => {
    triggerFoley('relay');
    setError(null);
    try {
      await executeXmlBrowserAction(item, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadMore = async () => {
    if (!currentPage || loadingMore) return;
    const seq = ++reqSeqRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const nextPage = await browseXmlBrowser(currentPage.cmd, {
        itemId: currentPage.itemId,
        searchTerm: currentPage.searchTerm,
        actionSpec: currentPage.actionSpec,
        itemParams: currentPage.itemParams,
        commonParams: currentPage.commonParams,
        start: currentPage.items.length,
        limit: PAGE_SIZE,
      });
      if (seq !== reqSeqRef.current) return;
      setStack((prev) => {
        if (prev.length === 0) return prev;
        const copy = [...prev];
        const last = copy[copy.length - 1];
        copy[copy.length - 1] = {
          ...last,
          page: {
            ...last.page,
            items: [...last.page.items, ...nextPage.items],
            total: Math.max(last.page.total, nextPage.total),
          },
        };
        return copy;
      });
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleRefresh = async () => {
    triggerFoley('keypress');
    if (!currentPage) {
      await loadRoot();
      return;
    }
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const refreshed = await browseXmlBrowser(currentPage.cmd, {
        itemId: currentPage.itemId,
        searchTerm: currentPage.searchTerm,
        actionSpec: currentPage.actionSpec,
        itemParams: currentPage.itemParams,
        commonParams: currentPage.commonParams,
        start: 0,
        limit: PAGE_SIZE,
      });
      if (seq !== reqSeqRef.current) return;
      setStack((prev) => {
        if (prev.length === 0) return prev;
        const copy = [...prev];
        copy[copy.length - 1] = { ...copy[copy.length - 1], page: refreshed };
        return copy;
      });
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const handleSearchSubmit = (e: React.FormEvent, item: XmlBrowserItem) => {
    e.preventDefault();
    const key = `${currentPage?.cmd ?? item.cmd}:${item.id}`;
    const query = (searchDrafts[key] ?? '').trim();
    if (!query) return;
    void openChildItem(item, query);
  };

  const navigateBack = () => {
    reqSeqRef.current += 1;
    setLoading(false);
    setStack((prev) => prev.slice(0, -1));
    setError(null);
  };

  const jumpBreadcrumb = (index: number) => {
    reqSeqRef.current += 1;
    setLoading(false);
    if (index < 0) {
      setStack([]);
    } else {
      setStack((prev) => prev.slice(0, index + 1));
    }
    setError(null);
  };

  const apps = rootItems.filter((item) => item.kind === 'app');
  const radios = rootItems.filter((item) => item.kind !== 'app');

  return (
    <div className="space-y-3">
      {/* Breadcrumb & Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-p39-border/70 bg-crt-bg px-3 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {stack.length > 0 && (
            <button
              type="button"
              onClick={navigateBack}
              className="muthur-btn muthur-btn-ghost mr-1 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold uppercase"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
              BACK
            </button>
          )}
          <button
            type="button"
            onClick={() => jumpBreadcrumb(-1)}
            className={`px-1.5 py-0.5 font-semibold tracking-wider uppercase focus-visible:outline-2 focus-visible:outline-p39-primary ${
              stack.length === 0 ? 'text-p39-primary' : 'text-p39-secondary hover:text-p39-bright'
            }`}
          >
            APPS &amp; RADIO
          </button>
          {stack.map((entry, idx) => (
            <React.Fragment key={`${entry.label}-${idx}`}>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-p39-muted" aria-hidden={true} />
              <button
                type="button"
                onClick={() => jumpBreadcrumb(idx)}
                className={`max-w-[14rem] truncate px-1.5 py-0.5 font-semibold tracking-wider uppercase focus-visible:outline-2 focus-visible:outline-p39-primary ${
                  idx === stack.length - 1
                    ? 'text-p39-primary'
                    : 'text-p39-secondary hover:text-p39-bright'
                }`}
              >
                {entry.label}
              </button>
            </React.Fragment>
          ))}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRefresh()}
          className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase"
          title="Refresh current Apps / Radio view"
        >
          <RefreshCw className="h-3 w-3" aria-hidden={true} />
          REFRESH
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="border border-[#FF3318]/70 bg-[#400C08]/85 px-3 py-2 text-xs text-[#FF8A75]"
        >
          XMLBROWSER ERROR: {error}
        </div>
      )}

      {loading ? (
        <div className="border border-p39-border/60 bg-crt-bg px-4 py-10 text-center text-xs tracking-widest text-p39-primary uppercase">
          QUERYING LMS SUBSPACE RELAY (MENU:1)...
        </div>
      ) : !currentPage ? (
        /* Root Apps & Internet Radios Grid */
        <div className="space-y-4">
          {rootItems.length === 0 ? (
            <div className="border border-dashed border-p39-border/60 bg-crt-bg px-4 py-10 text-center text-xs text-p39-secondary">
              No LMS Apps or Internet Radio plugins reported by server.
            </div>
          ) : (
            <>
              {apps.length > 0 && (
                <div className="space-y-2">
                  <h2 className="flex items-center gap-1.5 font-display text-xs font-bold tracking-[0.16em] text-p39-secondary uppercase">
                    <Sparkles className="h-3.5 w-3.5 text-[#FFB000]" aria-hidden={true} />
                    INSTALLED LMS APPS ({apps.length})
                  </h2>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {apps.map((item) => (
                      <button
                        key={`app-${item.cmd}-${item.id}`}
                        type="button"
                        onClick={() => void openRootPlugin(item)}
                        className="group flex items-center gap-3 border border-p39-border/70 bg-crt-bg p-3 text-left transition-colors hover:border-p39-primary hover:bg-crt-panel-elev focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-p39-primary"
                      >
                        <div className="h-12 w-12 shrink-0">
                          <PhosphorArtwork
                            src={item.icon}
                            alt={`${item.name} icon`}
                            phosphorTint={preferences.phosphorArt}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-display text-sm font-bold text-p39-bright group-hover:text-p39-primary">
                              {item.name}
                            </span>
                            <span className="shrink-0 border border-[#FFB000]/60 bg-[#361C04]/70 px-1 py-0.5 text-[9px] font-semibold text-[#FFB000] uppercase">
                              APP
                            </span>
                          </div>
                          {item.subtitle && (
                            <div className="mt-0.5 truncate text-[11px] text-p39-secondary">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-p39-muted group-hover:text-p39-primary"
                          aria-hidden={true}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {radios.length > 0 && (
                <div className="space-y-2">
                  <h2 className="flex items-center gap-1.5 font-display text-xs font-bold tracking-[0.16em] text-p39-secondary uppercase">
                    <Radio className="h-3.5 w-3.5 text-[#4CEEFF]" aria-hidden={true} />
                    INTERNET RADIO RELAYS ({radios.length})
                  </h2>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {radios.map((item) => (
                      <button
                        key={`radio-${item.cmd}-${item.id}`}
                        type="button"
                        onClick={() => void openRootPlugin(item)}
                        className="group flex items-center gap-3 border border-p39-border/70 bg-crt-bg p-3 text-left transition-colors hover:border-p39-primary hover:bg-crt-panel-elev focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-p39-primary"
                      >
                        <div className="h-12 w-12 shrink-0">
                          <PhosphorArtwork
                            src={item.icon}
                            alt={`${item.name} icon`}
                            phosphorTint={preferences.phosphorArt}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-display text-sm font-bold text-p39-bright group-hover:text-p39-primary">
                              {item.name}
                            </span>
                            <span className="shrink-0 border border-[#4CEEFF]/60 bg-[#05181C] px-1 py-0.5 text-[9px] font-semibold text-[#4CEEFF] uppercase">
                              RADIO
                            </span>
                          </div>
                          {item.subtitle && (
                            <div className="mt-0.5 truncate text-[11px] text-p39-secondary">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-p39-muted group-hover:text-p39-primary"
                          aria-hidden={true}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* Recursive XMLBrowser Page */
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-p39-secondary">
            <span className="font-display font-bold tracking-wider text-p39-bright uppercase">
              {currentPage.title}
            </span>
            <span className="tabular-nums">
              {currentPage.items.length} / {currentPage.total} ENTRIES
            </span>
          </div>

          {currentPage.items.length === 0 ? (
            <div className="border border-dashed border-p39-border/60 bg-crt-bg px-4 py-8 text-center text-xs text-p39-secondary">
              No entries returned for this channel.
            </div>
          ) : (
            <ul className="divide-y divide-p39-border/45 border border-p39-border/70 bg-crt-bg">
              {currentPage.items.map((item, idx) => {
                const draftKey = `${currentPage.cmd}:${item.id}`;
                const isDirectPlay =
                  item.isAudio || item.goAction === 'play' || item.style === 'itemplay';
                const canOpen = item.hasItems && !item.isSearch;
                const isFav = isFavoriteUrl(item.url);

                if (item.isSearch) {
                  return (
                    <li key={`${item.id}-${idx}`} className="p-3">
                      <form
                        onSubmit={(e) => handleSearchSubmit(e, item)}
                        className="flex flex-col gap-2 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-2 sm:w-56 sm:shrink-0">
                          <Search className="h-4 w-4 shrink-0 text-[#FFB000]" aria-hidden={true} />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#FFE48F]">
                              {item.name}
                            </div>
                            {item.subtitle && (
                              <div className="truncate text-[10px] text-p39-secondary">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <label htmlFor={`xml-search-${idx}`} className="sr-only">
                            {item.inputPrompt || item.name}
                          </label>
                          <input
                            id={`xml-search-${idx}`}
                            type="text"
                            value={searchDrafts[draftKey] ?? ''}
                            onChange={(e) =>
                              setSearchDrafts((prev) => ({
                                ...prev,
                                [draftKey]: e.target.value,
                              }))
                            }
                            placeholder={item.inputPrompt || `SEARCH ${item.name.toUpperCase()}...`}
                            className="muthur-input min-w-0 flex-1 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={!(searchDrafts[draftKey] ?? '').trim()}
                            className="muthur-btn muthur-btn-amber shrink-0 px-3 py-1.5 text-xs font-semibold uppercase"
                          >
                            [SEARCH]
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                }

                return (
                  <li
                    key={`${item.id}-${idx}`}
                    className="flex flex-wrap items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-crt-panel-elev sm:flex-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (canOpen) {
                          void openChildItem(item);
                        } else if (isDirectPlay) {
                          void runAudioAction(item, 'play');
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-p39-primary"
                    >
                      {item.icon ? (
                        <div className="h-9 w-9 shrink-0">
                          <PhosphorArtwork
                            src={item.icon}
                            alt=""
                            phosphorTint={preferences.phosphorArt}
                            className="h-full w-full"
                          />
                        </div>
                      ) : (
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center border border-p39-border/70 bg-crt-panel text-p39-secondary"
                          aria-hidden={true}
                        >
                          {canOpen ? (
                            <FolderOpen className="h-4 w-4" />
                          ) : (
                            <Radio className="h-4 w-4" />
                          )}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-p39-bright">{item.name}</div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-p39-secondary">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.url && (
                        <button
                          type="button"
                          aria-pressed={isFav}
                          aria-label={
                            isFav
                              ? `Remove "${item.name}" from Favorites`
                              : `Pin "${item.name}" to Favorites`
                          }
                          onClick={() => {
                            triggerFoley('confirm');
                            void toggleFavorite({
                              url: item.url,
                              title: item.name,
                              icon: item.icon,
                            });
                          }}
                          className={`muthur-btn flex h-7 w-7 items-center justify-center p-0 ${
                            isFav ? 'muthur-btn-amber' : 'muthur-btn-ghost'
                          }`}
                          title={isFav ? 'Pinned in Favorites' : 'Pin to Favorites'}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`}
                            aria-hidden={true}
                          />
                        </button>
                      )}
                      {isDirectPlay && (
                        <>
                          <button
                            type="button"
                            onClick={() => void runAudioAction(item, 'play')}
                            className="muthur-btn muthur-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold uppercase"
                          >
                            <Play className="h-3 w-3" aria-hidden={true} />
                            PLAY
                          </button>
                          <button
                            type="button"
                            onClick={() => void runAudioAction(item, 'add')}
                            className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase"
                            title={`Add "${item.name}" to queue`}
                          >
                            <Plus className="h-3 w-3" aria-hidden={true} />
                            ADD
                          </button>
                        </>
                      )}
                      {canOpen && (
                        <button
                          type="button"
                          onClick={() => void openChildItem(item)}
                          className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase"
                        >
                          OPEN
                          <ChevronRight className="h-3 w-3" aria-hidden={true} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {currentPage.items.length < currentPage.total && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="muthur-btn muthur-btn-ghost px-4 py-1.5 text-xs font-semibold uppercase"
              >
                {loadingMore
                  ? 'LOADING MORE...'
                  : `[LOAD MORE (${currentPage.total - currentPage.items.length} REMAINING)]`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
