import { useSyncExternalStore } from 'react';

// Praznično obaveštenje za slanje paketa: automatski se gasi 12.01.2027. u 00:00 (Europe/Belgrade).
const KRAJ_PRAZNIKA_MS = Date.parse('2027-01-12T00:00:00+01:00');
const bezPracenja = () => () => {};

export function usePraznicnoObavestenje(): boolean {
    return useSyncExternalStore(
        bezPracenja,
        () => Date.now() < KRAJ_PRAZNIKA_MS,
        () => Date.now() < KRAJ_PRAZNIKA_MS
    );
}

export const PRAZNIK_NASLOV = 'Neradni dani: 6–11. januar';
export const PRAZNIK_TEKST = 'Porudžbine primamo normalno — prvi dan slanja paketa posle praznika je 12. januar.';
