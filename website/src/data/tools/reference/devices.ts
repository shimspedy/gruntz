import type { Provenance } from '../types';

/**
 * Devices worn on U.S. military ribbons. Written from 32 CFR § 578.61 (July 1, 2008
 * edition), which covers the Army rules. Other services have their own devices.
 */
export interface RibbonDevice {
  slug: string;
  name: string;
  summary: string;
  looks: string;
  rules: string[];
  /** Medal slugs it is worn on, where the regulation lists them. */
  medals: string[];
}

export const devices: RibbonDevice[] = [
  {
    slug: 'oak-leaf-cluster', name: 'Oak leaf cluster',
    summary: 'An oak leaf cluster shows that the same decoration or unit award has been earned again.',
    looks: 'A bronze or silver twig with four oak leaves and three acorns.',
    rules: ['It marks the second and each later award.', 'One silver cluster replaces five bronze ones.', 'No more than four clusters are worn on one ribbon.', 'The Army does not use it on the Air Medal, which takes numerals.'],
    medals: ['silver-star', 'legion-of-merit', 'bronze-star-medal', 'purple-heart', 'meritorious-service-medal', 'army-commendation-medal', 'army-achievement-medal'],
  },
  {
    slug: 'v-device', name: '“V” device',
    summary: 'The “V” device shows that an award was given for valor in conflict with an armed enemy.',
    looks: 'A bronze block letter V, 1/4 inch high, with serifs at the top.',
    rules: ['It began on the Bronze Star Medal.', 'The Army allowed it on the Air Medal and Army Commendation Medal from February 29, 1964.', 'It was allowed on the Joint Service Commendation Medal from June 25, 1963.', 'Only one “V” is worn on a ribbon.', 'DoD changed the rules for valor devices after 2008, so check the current awards manual.'],
    medals: ['bronze-star-medal', 'air-medal', 'army-commendation-medal'],
  },
  {
    slug: 'service-star', name: 'Service star',
    summary: 'A service star shows an additional award or campaign on a campaign or service ribbon.',
    looks: 'A bronze or silver five-pointed star, 3/16 inch across.',
    rules: ['One silver star replaces five bronze stars.', 'A bronze star on a parachutist badge marks a combat jump.'],
    medals: ['world-war-i-victory-medal', 'american-defense-service-medal', 'american-campaign-medal', 'asiatic-pacific-campaign-medal', 'european-african-middle-eastern-campaign-medal', 'korean-service-medal', 'armed-forces-expeditionary-medal', 'vietnam-service-medal', 'national-defense-service-medal', 'humanitarian-service-medal', 'prisoner-of-war-medal', 'southwest-asia-service-medal', 'military-outstanding-volunteer-service-medal'],
  },
  {
    slug: 'arrowhead-device', name: 'Arrowhead device',
    summary: 'The arrowhead device marks a combat parachute jump, glider landing, helicopter assault or amphibious assault.',
    looks: 'A bronze arrowhead, 1/4 inch high.',
    rules: ['The soldier must have taken part as a member of an organized force on an assigned tactical mission.', 'They must have left the aircraft or watercraft, as the landing required.', 'Individual credit depends on the unit receiving assault credit.', 'Only one arrowhead is worn on a ribbon.'],
    medals: ['asiatic-pacific-campaign-medal', 'european-african-middle-eastern-campaign-medal', 'korean-service-medal', 'vietnam-service-medal', 'armed-forces-expeditionary-medal', 'global-war-on-terrorism-expeditionary-medal'],
  },
  {
    slug: 'award-numerals', name: 'Award numerals',
    summary: 'Numerals show how many times certain Army awards have been earned.',
    looks: 'Arabic numerals, 3/16 inch high.',
    rules: ['The ribbon alone stands for the first award, so numerals start at 2.', 'They are worn on the Air Medal, the Multinational Force and Observers Medal, the Overseas Service Ribbon and the Army Reserve Components Overseas Training Ribbon.', 'On the NCO Professional Development Ribbon, the numeral shows the highest level of schooling completed.'],
    medals: ['air-medal'],
  },
  {
    slug: 'm-device', name: '“M” device',
    summary: 'The “M” device marks Guard and Reserve mobilization for a designated U.S. operation.',
    looks: 'A bronze letter M, 1/4 inch high, with serifs at the bottom.',
    rules: ['It is worn on the Armed Forces Reserve Medal.', 'The member must be called up, or volunteer and serve, on active duty for a designated operation.'],
    medals: ['armed-forces-reserve-medal'],
  },
  {
    slug: 'hourglass-device', name: 'Hourglass device',
    summary: 'The hourglass marks each 10-year period earned on the Armed Forces Reserve Medal.',
    looks: 'A small bronze, silver or gold hourglass.',
    rules: ['Bronze marks the first 10-year award.', 'Silver marks the second and gold the third.', 'The fourth is shown by a gold hourglass followed by a bronze one.'],
    medals: ['armed-forces-reserve-medal'],
  },
  {
    slug: 'medal-clasps', name: 'Medal clasps',
    summary: 'A clasp is a small bar that adds a detail, such as a place, a campaign or a repeat award.',
    looks: 'A narrow metal bar, often with words or loops on it.',
    rules: ['Except on the Army Good Conduct Medal, clasps are worn only on the medal’s hanging ribbon.', 'Good Conduct Medal clasps use loops in bronze, silver or gold to count periods of service.', '“Wintered Over” clasps on the Antarctica Service Medal are bronze for the first winter, gold for the second and silver for the third.'],
    medals: ['army-good-conduct-medal', 'world-war-i-victory-medal', 'american-defense-service-medal', 'army-of-occupation-medal', 'antarctica-service-medal'],
  },
  {
    slug: 'berlin-airlift-device', name: 'Berlin Airlift device',
    summary: 'The Berlin Airlift device is a small gold-colored aircraft worn on the Army of Occupation Medal.',
    looks: 'A gold-colored C-54 aircraft with a 3/8-inch wingspan.',
    rules: ['It is worn on both the service ribbon and the hanging ribbon of the Army of Occupation Medal.'],
    medals: ['army-of-occupation-medal'],
  },
];

export const devicesProvenance: Provenance = {
  verified: '2026-11-30',
  sources: [{ label: '32 CFR § 578.61, Appurtenances to military decorations (July 1, 2008 edition)', url: 'https://www.govinfo.gov/content/pkg/CFR-2008-title32-vol3/xml/CFR-2008-title32-vol3-part578.xml' }],
  notes: 'These are the Army rules in the 2008 edition of the federal regulation, which is no longer in the current Code of Federal Regulations. Other services use different devices, and current manuals may differ.',
  unverified: ['Confirm current valor device rules (V, C and R devices) against DoDM 1348.33.'],
};
