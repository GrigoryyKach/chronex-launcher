// The core's table of thresholds and rarities, for the dev server's stand-in and the tests only.
import type { Theme } from './achievements.ts';

/** Threshold and rarity (Common, Uncommon, Rare, Epic, Legendary) of each step. */
export const TABLE: Record<Theme, string[]> = {
  collector: ['50C', '100U', '250R', '500E', '1000L'],
  platformAgnostic: ['3C', '5R', '10E'],
  bigSpender: ['100C', '500C', '1000U', '5000R', '10000R', '25000E', '50000E', '100000L', '200000L'],
  marathoner: ['3C', '5U', '8R', '12E'],
  timeIsRelative: ['100C', '500U', '1000R', '5000E', '10000E', '25000L', '50000L', '100000L'],
  regular: ['50C', '100U', '250R', '500E'],
  nightOwl: ['1C', '10R', '50E'],
  finisher: ['5C', '25U', '50R', '100R', '250E', '500L', '1000L'],
  platinumHunter: ['1U', '5R', '15R', '30E', '50E', '100L'],
  speedrunner: ['1C', '5U', '15U', '30R', '50R', '100E', '250E', '500L', '1000L'],
  patience: ['1U', '5R', '15R', '30E', '50E', '100E', '250L', '500L', '1000L'],
  critic: ['10C', '50U', '100R', '250R', '500E', '1000L'],
  replayValue: ['3U', '5R', '7E', '10E', '20L'],
  focusMode: ['5C', '15R'],
  dailyGrind: ['3C', '7U', '30R', '100E', '200E', '365L', '500L'],
  iceBreaker: ['1C', '5U', '10U', '25R', '50R', '100E', '200E', '365L', '500L'],
  storyteller: ['1C', '10U', '50R', '100E', '250L'],
  earlyBird: ['1C', '10R', '50E'],
  buffet: ['3C', '5U', '7R', '10E'],
  soulmate: ['50C', '100U', '250R', '500E', '1000L'],
  comeback: ['1C', '5U', '10R', '25E'],
  masterpiece: ['1C', '5U', '10R', '25E'],
  weekender: ['5C', '25U', '52R', '104E'],
  newYear: ['1C', '3R', '5E'],
  perfectMonth: ['1U', '2U', '3R', '6R', '9E', '12E', '18L', '24L'],
};
