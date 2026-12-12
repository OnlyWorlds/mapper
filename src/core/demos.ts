// Written by walk/demos.mjs from keyless reads of OnlyWorlds on 2026-12-11: the public demo worlds
// the home shows a stranger, each with what its card says (its maps and its layouts, counted the
// home's way, and the picture it leads with: src/core/home.ts). A stranger's home reads nothing; a
// press on a card reads the world live. Run it again when a demo world's maps change.

export interface DemoWorld {
  id: string;
  name: string;
  /** A few words after the name. */
  words: string;
  /** Maps someone drew or pictured. */
  maps: number;
  /** Maps worked out from the world's links. */
  layouts: number;
  /** The first pictured map's picture, in the home's order, or null. */
  cover: string | null;
}

export const DEMOS: readonly DemoWorld[] = [
  {
    id: "0695db52-5433-7332-8000-db7fe10da375",
    name: "Moppetopia",
    words: "a small demo world",
    maps: 2,
    layouts: 1,
    cover: "https://media.onlyworlds.com/worlds/moppetopia/maps/moppetopia-space-v2.webp"
  },
  {
    id: "49501a68-179b-4a3c-8eaf-7f46f73d5fd2",
    name: "Sikelia",
    words: "a large one, an island of city plans",
    maps: 214,
    layouts: 1,
    cover: "https://media.onlyworlds.com/worlds/sikelia/maps/sikelia-world-f9bd4f3e-ext500.webp"
  },
  {
    id: "721d154b-43f3-4cc1-b7b4-7ea2b83c401e",
    name: "Blood Meridian: the scalp country, 1849-50",
    words: "a novel’s route, mapped",
    maps: 2,
    layouts: 1,
    cover: "https://media.onlyworlds.com/worlds/blood-meridian/itinerary-base-1849.webp"
  }
];
