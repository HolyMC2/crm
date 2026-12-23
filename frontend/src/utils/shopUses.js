/** Whether this shop works with any of `traits` (the boot's `uses`: lots, serials, quality, makes, quotes); a boot from before it said so hides nothing. */
export const shopUses = (boot, ...traits) =>
  !Array.isArray(boot?.uses) ||
  traits.some((trait) => boot.uses.includes(trait))
