import { t } from "@lingui/core/macro";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useRef, useState } from "react";
import { HiMagnifyingGlass, HiMiniPlus } from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import Checkbox from "~/components/Checkbox";
import {
  menuContentClass,
  menuIconClass,
  menuItemClass,
  menuSeparatorClass,
} from "~/components/menuStyles";
import { filterMemberOptions } from "~/utils/member-search";

interface MemberOption {
  key: string;
  value: string;
  selected: boolean;
  email?: string | null;
  leftIcon?: React.ReactNode;
}

interface MemberPickerProps {
  children: React.ReactNode;
  items: MemberOption[];
  onSelect: (item: MemberOption) => void;
  onCreate?: () => void;
  createNewItemLabel?: string;
  ariaLabel: string;
  disabled?: boolean;
}

export default function MemberPicker({
  children,
  items,
  onSelect,
  onCreate,
  createNewItemLabel,
  ariaLabel,
  disabled = false,
}: MemberPickerProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const matchingItems = filterMemberOptions(items, query);

  return (
    <DropdownMenu.Root modal={false} onOpenChange={() => setQuery("")}>
      <DropdownMenu.Trigger
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        className="h-full w-full cursor-pointer text-left disabled:cursor-not-allowed"
      >
        {children}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        ref={menuRef}
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className={twMerge(
          menuContentClass,
          "max-h-[min(350px,var(--radix-popper-available-height))]",
        )}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Tab") {
            event.preventDefault();
            inputRef.current?.focus();
          }
        }}
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 border-b border-light-200 bg-white p-2 dark:border-dark-400 dark:bg-dark-300">
          <input
            ref={inputRef}
            autoFocus
            type="search"
            aria-label={t`Search members`}
            placeholder={t`Search members`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Keep text entry in the input and reserve arrows or Tab for
              // moving from the search field to the filtered menu items.
              event.stopPropagation();
              if (event.key === "Enter") event.preventDefault();
              if (!["ArrowDown", "ArrowUp", "Tab"].includes(event.key)) return;

              event.preventDefault();
              const options = menuRef.current?.querySelectorAll<HTMLElement>(
                '[role="menuitemcheckbox"], [role="menuitem"]',
              );
              const fromEnd =
                event.key === "ArrowUp" ||
                (event.key === "Tab" && event.shiftKey);
              (fromEnd ? options?.[options.length - 1] : options?.[0])?.focus();
            }}
            className="w-full rounded-md border-0 bg-light-100 py-1.5 pr-2 pl-8 text-xs text-light-1000 placeholder:text-light-700 focus:ring-2 focus:ring-light-700 focus:outline-hidden dark:bg-dark-400 dark:text-dark-1000 dark:placeholder:text-dark-700 dark:focus:ring-dark-700"
          />
          <HiMagnifyingGlass
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-light-700 dark:text-dark-700"
          />
        </div>
        {matchingItems.length ? (
          matchingItems.map((item) => (
            <DropdownMenu.CheckboxItem
              key={item.key}
              checked={item.selected}
              className={menuItemClass}
              onSelect={(event) => {
                event.preventDefault();
                onSelect(item);
              }}
            >
              <span className="pointer-events-none flex">
                <Checkbox
                  checked={item.selected}
                  readOnly
                  tabIndex={-1}
                  aria-hidden
                />
              </span>
              {item.leftIcon && <span aria-hidden="true">{item.leftIcon}</span>}
              <span className="truncate">{item.value}</span>
            </DropdownMenu.CheckboxItem>
          ))
        ) : (
          <div
            className="px-2.5 py-1.5 text-xs text-light-900 dark:text-dark-900"
            role="status"
          >
            {query.trim() ? t`No members found` : t`No members`}
          </div>
        )}
        {onCreate && (
          <>
            <DropdownMenu.Separator className={menuSeparatorClass} />
            <DropdownMenu.Item className={menuItemClass} onSelect={onCreate}>
              <HiMiniPlus className={menuIconClass} />
              {createNewItemLabel}
            </DropdownMenu.Item>
          </>
        )}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
