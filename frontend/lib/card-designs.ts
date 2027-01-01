// Keep the order of the swatches stable across Home and Preferences.
export const cardDesigns = ["jade", "chrome", "ember", "tide", "silk", "plasma"] as const;
export type CardDesign = typeof cardDesigns[number];

export const cardNames: Record<CardDesign, string> = {
  jade: "Jade",
  chrome: "Liquid chrome",
  ember: "Ember",
  tide: "Blue tide",
  silk: "Rose silk",
  plasma: "Violet plasma",
};
