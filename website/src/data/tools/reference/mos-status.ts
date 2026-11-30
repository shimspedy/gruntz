/**
 * Marine MOSs that NAVMC 1200.1M still lists but marks "an obsolete MOS, no longer in use".
 * Keyed by `${category}|${code}`. They stay in the list with a label and have no page.
 */
export const obsoleteMos = new Set<string>([
  'enlisted|0317',
  'enlisted|0365',
  'enlisted|0431',
  'enlisted|0481',
  'enlisted|0522',
  'enlisted|0538',
  'enlisted|1316',
  'enlisted|1812',
  'enlisted|1867',
  'enlisted|1869',
  'enlisted|2161',
  'enlisted|2611',
  'enlisted|6122',
  'enlisted|6313',
  'enlisted|6333',
  'enlisted|6386',
  'enlisted|6862',
  'enlisted|7236',
  'enlisted|7242',
  'enlisted|7372',
  'enlisted|8021',
  'officer|0534',
  'officer|1802',
  'officer|7208',
  'officer|7210',
  'officer|7507',
  'officer|7536',
  'officer|7538',
  'officer|7539',
  'officer|7543',
  'officer|7562',
  'officer|7588',
  'officer|7589',
  'officer|8021',
  'officer|8832',
  'officer|8858',
]);

/** Marine Corps messages that changed an MOS after the manual was published. */
export const MARADMINS: Record<string, { label: string; url: string }> = {
  // No direct link found yet, so this opens the official list.
  '470/26': { label: 'MARADMIN 470/26 (in the MARADMINs list)', url: 'https://www.marines.mil/News/Messages/MARADMINS/' },
  '518/26': { label: 'MARADMIN 518/26', url: 'https://www.marines.mil/News/Messages/Messages-Display/Article/4631484/out-of-cycle-inclusion-of-new-mos-requirements-for-necessary-mos-6053-in-the-fi/' },
  '296/26': { label: 'MARADMIN 296/26', url: 'https://www.marines.mil/News/Messages/Messages-Display/Article/4528480/out-of-cycle-inclusion-and-notification-of-implementation-guidance-for-new-prim/' },
};

/** Where the 0315 page's unit background comes from. */
export const SCOUT_RELEASE = { label: 'U.S. Marine Corps, “USMC Announces 0315 Scout MOS”', url: 'https://www.marines.mil/News/Press-Releases/Press-Release-Display/Article/4530431/usmc-announces-0315-scout-mos/' };
