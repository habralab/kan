import { useRouter } from "next/router";
import {
  Combobox,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Dialog,
  DialogBackdrop,
  DialogPanel,
} from "@headlessui/react";
import { t } from "@lingui/core/macro";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  HiDocumentText,
  HiFolder,
  HiMagnifyingGlass,
  HiXMark,
} from "react-icons/hi2";

import {
  getSearchWorkspaceQueryKey,
  searchWorkspace,
} from "@kan/api-client/hooks";

import { useDebounce } from "~/hooks/useDebounce";
import { useWorkspace } from "~/providers/workspace";

export default function CommandPallette({
  onClose,
  boardScope,
}: {
  onClose: () => void;
  boardScope: { publicId: string; name: string } | null;
}) {
  const [query, setQuery] = useState("");
  const [searchAllBoards, setSearchAllBoards] = useState(false);
  const { workspace } = useWorkspace();
  const router = useRouter();
  const boardPublicId = searchAllBoards ? undefined : boardScope?.publicId;

  const [debouncedQuery] = useDebounce(query.trim(), 300);
  const currentQuery = query.trim() === debouncedQuery;
  const params = {
    query: debouncedQuery,
    ...(boardPublicId ? { boardPublicId, limit: 30 } : {}),
  };

  const search = useInfiniteQuery({
    queryKey: [
      ...getSearchWorkspaceQueryKey(workspace.publicId, params),
      "pages",
    ],
    enabled: Boolean(workspace.publicId && debouncedQuery),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      searchWorkspace(
        workspace.publicId,
        { ...params, cursor: pageParam },
        { signal },
      ),
    getNextPageParam: (lastPage) => lastPage.data.nextCursor ?? undefined,
  });

  const results =
    debouncedQuery && currentQuery
      ? (search.data?.pages.flatMap(({ data }) => data.results) ?? [])
      : [];

  return (
    <Dialog className="relative z-50" open onClose={onClose}>
      <DialogBackdrop
        transition
        className="fixed inset-0 bg-light-50/40 transition-opacity data-closed:opacity-0 data-enter:duration-300 data-enter:ease-out data-leave:duration-200 data-leave:ease-in dark:bg-dark-50/40"
      />

      <div className="fixed inset-0 z-50 w-screen overflow-y-auto">
        <div className="flex min-h-full items-start justify-center p-4 text-center sm:items-start sm:p-0">
          <DialogPanel
            transition
            className="relative mt-[25vh] w-full max-w-[550px] transform divide-y divide-gray-100 overflow-hidden rounded-lg border border-light-600 bg-white/90 shadow-3xl-light backdrop-blur-[6px] transition-all data-closed:translate-y-4 data-closed:opacity-0 data-enter:duration-300 data-enter:ease-out data-leave:duration-200 data-leave:ease-in sm:data-closed:translate-y-0 sm:data-closed:scale-95 dark:divide-white/10 dark:border-dark-600 dark:bg-dark-100/90 dark:shadow-3xl-dark"
          >
            <Combobox>
              <div className="grid grid-cols-1">
                <ComboboxInput
                  autoFocus
                  className="col-start-1 row-start-1 h-12 w-full border-0 bg-transparent pr-4 pl-11 text-sm text-light-900 placeholder:text-light-700 focus:ring-0 focus:outline-hidden dark:text-dark-900 dark:placeholder:text-dark-700"
                  placeholder={
                    boardPublicId
                      ? t`Search cards on this board...`
                      : t`Search boards and cards...`
                  }
                  aria-label={
                    boardPublicId
                      ? t`Search cards on this board`
                      : t`Search boards and cards`
                  }
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && results.length > 0) {
                      event.preventDefault();

                      const targetOption =
                        document.querySelector(
                          '[data-headlessui-state*="active"][role="option"]',
                        ) ?? document.querySelector('[role="option"]');

                      if (targetOption) {
                        (targetOption as HTMLElement).click();
                      }
                    }
                  }}
                />
                <HiMagnifyingGlass
                  className="pointer-events-none col-start-1 row-start-1 ml-4 size-5 self-center text-light-700 dark:text-dark-700"
                  aria-hidden="true"
                />
              </div>

              {boardScope && (
                <div className="border-t border-light-300 px-4 py-2 text-left dark:border-dark-300">
                  {boardPublicId ? (
                    <button
                      type="button"
                      onClick={() => setSearchAllBoards(true)}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-light-200 px-2 py-1 text-xs text-light-950 hover:bg-light-300 dark:bg-dark-200 dark:text-dark-950 dark:hover:bg-dark-300"
                      aria-label={t`Search all boards in this workspace`}
                    >
                      <span className="truncate">{t`In ${boardScope.name}`}</span>
                      <HiXMark
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSearchAllBoards(false)}
                      className="text-xs text-light-700 hover:text-light-1000 dark:text-dark-700 dark:hover:text-dark-1000"
                    >
                      {t`Search in ${boardScope.name}`}
                    </button>
                  )}
                </div>
              )}

              {results.length > 0 && (
                <ComboboxOptions
                  static
                  modal={false}
                  className="max-h-72 scroll-py-2 overflow-y-auto py-2"
                >
                  {results.map((result) => {
                    const url =
                      result.type === "board"
                        ? `/boards/${result.publicId}`
                        : `/cards/${result.publicId}${
                            result.boardPublicId === boardScope?.publicId
                              ? `?returnUrl=${encodeURIComponent(router.asPath)}`
                              : ""
                          }`;

                    return (
                      <ComboboxOption
                        key={`${result.type}-${result.publicId}`}
                        value={result}
                        className="cursor-pointer px-4 py-3 select-none hover:bg-light-200 focus:outline-hidden data-focus:bg-light-200 dark:hover:bg-dark-200 dark:data-focus:bg-dark-200"
                        onClick={() => {
                          void router.push(url);
                          onClose();
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 shrink-0">
                            {result.type === "board" ? (
                              <HiFolder className="h-4 w-4 text-light-600 dark:text-dark-600" />
                            ) : (
                              <HiDocumentText className="h-4 w-4 text-light-600 dark:text-dark-600" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 text-left">
                            <div className="flex items-center gap-2">
                              <div className="truncate text-sm font-bold text-light-900 dark:text-dark-900">
                                {result.title}
                              </div>
                              {result.type === "card" &&
                                result.cardNumber != null &&
                                workspace.cardPrefix && (
                                  <span className="shrink-0 text-xs text-light-600 dark:text-dark-600">
                                    {workspace.cardPrefix}-{result.cardNumber}
                                  </span>
                                )}
                            </div>
                            {result.type === "card" && (
                              <div className="truncate text-xs text-light-700 dark:text-dark-700">
                                {`${t`in`} ${result.boardName} → ${result.listName}`}
                              </div>
                            )}
                          </div>
                        </div>
                      </ComboboxOption>
                    );
                  })}
                </ComboboxOptions>
              )}

              {search.hasNextPage && results.length > 0 && (
                <div className="border-t border-light-300 p-2 dark:border-dark-300">
                  <button
                    type="button"
                    onClick={() => void search.fetchNextPage()}
                    disabled={search.isFetchingNextPage}
                    className="w-full rounded-md px-3 py-2 text-sm text-light-900 hover:bg-light-200 disabled:opacity-60 dark:text-dark-900 dark:hover:bg-dark-200"
                  >
                    {search.isFetchingNextPage ? t`Loading...` : t`Show more`}
                  </button>
                </div>
              )}

              {debouncedQuery &&
                currentQuery &&
                search.isSuccess &&
                results.length === 0 && (
                  <div className="p-4 text-sm text-light-950 dark:text-dark-950">
                    {t`No results found for "${debouncedQuery}".`}
                  </div>
                )}
            </Combobox>
          </DialogPanel>
        </div>
      </div>
    </Dialog>
  );
}
