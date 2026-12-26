import { inBrowser, onContentUpdated } from 'vitepress';

const STORAGE_KEY = 'docs:code-group-tabs';

/**
 * The tab the reader chose in each kind of code group. A kind is the set of titles a group offers, so every group with
 * the same choices follows one answer, and a group with other choices keeps its own.
 */
type Choices = Record<string, string>;

const tabsOf = (group: Element): HTMLLabelElement[] => [...group.querySelectorAll<HTMLLabelElement>('.tabs > label')];

const titleOf = (tab: HTMLLabelElement): string => tab.dataset.title ?? tab.textContent.trim();

const kindOf = (group: Element): string =>
  tabsOf(group)
    .map((tab) => titleOf(tab))
    .toSorted()
    .join('|');

const readChoices = (): Choices => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Choices;
  } catch {
    // Storage the browser refuses, or a value something else wrote: the page works without the memory.
    return {};
  }
};

const saveChoices = (choices: Choices): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choices));
  } catch {
    // Same as above.
  }
};

/**
 * Shows one tab of a group: its radio and its block, which VitePress keeps in the same order.
 *
 * It sets both instead of clicking the tab. VitePress scrolls a clicked tab into view, which would move the page on
 * every load, and a tab that is already marked can still have another block showing.
 */
const show = (group: Element, index: number): void => {
  for (const [position, input] of group.querySelectorAll<HTMLInputElement>('.tabs > input').entries()) {
    input.checked = position === index;
  }

  for (const [position, block] of group.querySelectorAll('.blocks > *').entries()) {
    block.classList.toggle('active', position === index);
  }
};

/**
 * Shows, in every code group of the page, the tab the reader chose for its kind.
 */
const applyChoices = (): void => {
  const choices = readChoices();

  for (const group of document.querySelectorAll('.vp-code-group')) {
    const choice = choices[kindOf(group)];

    const index = tabsOf(group).findIndex((tab) => titleOf(tab) === choice);

    if (index !== -1) {
      show(group, index);
    }
  }
};

const rememberChoice = ({ target }: MouseEvent): void => {
  if (!(target instanceof HTMLInputElement)) {
    return;
  }

  const group = target.closest('.vp-code-group');

  const tab = target.labels?.[0];

  if (!group || !tab) {
    return;
  }

  saveChoices({ ...readChoices(), [kindOf(group)]: titleOf(tab) });

  applyChoices();
};

/**
 * Keeps the tab chosen in a code group across the groups of a page, across pages and across visits: a reader who picks
 * their package manager once sees it everywhere. VitePress does neither on its own.
 */
export const useSyncedCodeGroups = (): void => {
  if (!inBrowser) {
    return;
  }

  onContentUpdated(applyChoices);

  globalThis.addEventListener('click', rememberChoice);
};
