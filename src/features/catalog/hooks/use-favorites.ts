import { useEffect } from 'react';
import { create } from 'zustand';

const STORAGE_KEY = 'bareeq-favorites-v1';

type FavoritesState = {
  ids: string[];
  hydrated: boolean;
  setIds: (ids: string[]) => void;
  toggle: (id: string) => void;
};

const favoritesStore = create<FavoritesState>((set, get) => ({
  ids: [],
  hydrated: false,
  setIds: (ids) => set({ ids, hydrated: true }),
  toggle: (id) => {
    const current = get().ids;
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    set({ ids: next, hydrated: true });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions.
    }
  },
}));

export function useFavorites() {
  const { ids, hydrated, setIds, toggle } = favoritesStore();
  useEffect(() => {
    if (hydrated) return;
    try {
      const raw: unknown = JSON.parse(
        localStorage.getItem(STORAGE_KEY) ?? '[]',
      );
      if (Array.isArray(raw)) {
        setIds(raw.filter((item): item is string => typeof item === 'string'));
      } else {
        setIds([]);
      }
    } catch {
      setIds([]);
    }
  }, [hydrated, setIds]);

  return {
    favorites: ids,
    isFavorite: (id: string) => ids.includes(id),
    toggleFavorite: toggle,
  };
}
