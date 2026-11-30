import type { Branch, Provenance, Source } from '../types';

/**
 * One entry per U.S. military medal page (/reference/medals/<slug>/).
 *
 * FACT RULES
 *  - Entries with `cfr` were written from that section of 32 CFR Part 578, July 1, 2008
 *    edition (GovInfo). That part is no longer in the current CFR, so it is cited as a
 *    dated source. Two errors in it are deliberately not repeated: the 1962 date for the
 *    Army Medal of Honor (the resolution is from 1862), and the Prisoner of War Medal
 *    description, which is a copy of the Purple Heart's.
 *  - Anything that did not come from that text goes in `unverified`, and the page stamp
 *    then says some values are awaiting confirmation.
 *  - All prose is original. Pictures are in medal-images.ts, public domain only.
 */
export type MedalClass = 'decoration' | 'campaign' | 'service';

export const MEDAL_CLASSES: { id: MedalClass; name: string; plural: string; blurb: string }[] = [
  { id: 'decoration', name: 'Personal decoration', plural: 'Personal decorations', blurb: 'Given to one person for valor, heroism, achievement or meritorious service.' },
  { id: 'campaign', name: 'Campaign medal', plural: 'Campaign medals', blurb: 'Given for serving in a named war, campaign or operation.' },
  { id: 'service', name: 'Service medal', plural: 'Service and conduct medals', blurb: 'Given for a period or kind of service, good conduct, or captivity.' },
];

export interface Medal {
  slug: string;
  name: string;
  class: MedalClass;
  branches: Branch[];
  /** Year the medal was established. */
  year?: number;
  /** The law or order that created it, short. */
  basis?: string;
  /** Plain-language answer to "what is it for?", one sentence. */
  summary: string;
  /** Who can receive it and the main conditions. */
  criteria: string[];
  /** What the medal looks like. */
  design?: string;
  /** Section number of 32 CFR Part 578 (2008). */
  cfr?: number;
  /** Names used in reference/awards/*.ts, for the ribbon drawing and branch links. */
  awardNames: string[];
  unverified?: string[];
}

const ALL: Branch[] = ['army', 'marine-corps', 'navy', 'air-force', 'space-force', 'coast-guard'];
const SEA: Branch[] = ['navy', 'marine-corps'];
const AIR: Branch[] = ['air-force', 'space-force'];
const manual = 'Criteria and dates to be confirmed against the current service awards manual.';
const closed = (what: string) => `${what} to be confirmed against the current DoD awards manual (DoDM 1348.33).`;

export const medals: Medal[] = [
  // ─── Personal decorations ───────────────────────────────────────────────────
  {
    slug: 'medal-of-honor', name: 'Medal of Honor', class: 'decoration', branches: ALL, cfr: 9,
    summary: 'The Medal of Honor is the highest U.S. military award for valor, presented by the President in the name of Congress.',
    criteria: [
      'The recipient must have shown conspicuous gallantry and intrepidity at the risk of their life, above and beyond the call of duty.',
      'The act must take place in action against an enemy of the United States, in operations involving conflict with an opposing foreign force, or while serving with friendly foreign forces in an armed conflict the United States has not joined.',
      'The deed has to be so conspicuous that it clearly sets the person apart from their comrades, and it must have involved risk of life.',
    ],
    design: 'There are three versions: Army, Navy (also given to Marines and Coast Guardsmen) and Air Force. The Army medal is a gold-finished five-pointed star, one point down, with the head of Minerva at its center and a green enamel laurel wreath around it. It hangs from a bar marked “Valor” under an eagle, on a light blue neckband. Thirteen white stars sit on the ribbon pad.',
    awardNames: ['Medal of Honor'], unverified: ['Space Force recipients receive the Air Force version: confirm against the current DoD awards manual.'],
  },
  {
    slug: 'distinguished-service-cross', name: 'Distinguished Service Cross', class: 'decoration', branches: ['army'], cfr: 10, year: 1918, basis: 'Act of Congress, July 9, 1918',
    summary: 'The Distinguished Service Cross is the Army’s second-highest award for valor, for extraordinary heroism in combat.',
    criteria: ['Awarded for extraordinary heroism that does not justify the Medal of Honor, in action against an enemy or in conflict with an opposing force.', 'The act must be so notable, and the risk of life so extraordinary, that it sets the person apart from their comrades.'],
    design: 'A bronze cross with an eagle at the center and a scroll reading “For Valor” below it. The ribbon is blue, edged in white and red.',
    awardNames: ['Distinguished Service Cross'],
  },
  {
    slug: 'navy-cross', name: 'Navy Cross', class: 'decoration', branches: SEA, year: 1919, basis: 'Act of Congress, February 4, 1919',
    summary: 'The Navy Cross is the second-highest award for valor for Sailors and Marines, for extraordinary heroism in combat.',
    criteria: ['Awarded for extraordinary heroism in combat that does not justify the Medal of Honor.', 'It is the sea service equal of the Army’s Distinguished Service Cross and the Air Force Cross.'],
    awardNames: ['Navy Cross'], unverified: [manual],
  },
  {
    slug: 'defense-distinguished-service-medal', name: 'Defense Distinguished Service Medal', class: 'decoration', branches: ALL, year: 1970, basis: 'Executive Order 11545',
    summary: 'The Defense Distinguished Service Medal is the highest joint-service decoration, for exceptionally distinguished service in a position of great responsibility.',
    criteria: ['Awarded by the Secretary of Defense to senior officers for exceptional service in a joint position of great responsibility.', 'It recognizes joint duty. Service within one branch is recognized by that branch’s own Distinguished Service Medal.'],
    awardNames: ['Defense Distinguished Service Medal'], unverified: [manual],
  },
  {
    slug: 'army-distinguished-service-medal', name: 'Army Distinguished Service Medal', class: 'decoration', branches: ['army'], cfr: 11, year: 1918, basis: 'Act of Congress, July 9, 1918',
    summary: 'The Army Distinguished Service Medal recognizes exceptionally meritorious service to the government in a duty of great responsibility.',
    criteria: ['The service must be clearly exceptional. Doing normal duties exceptionally well is not enough on its own.', 'Outside wartime, “duty of great responsibility” covers fewer positions and calls for a conspicuously significant achievement.'],
    design: 'The coat of arms of the United States in bronze, inside a dark blue enamel ring reading “For Distinguished Service MCMXVIII.”',
    awardNames: [],
  },
  {
    slug: 'air-force-distinguished-service-medal', name: 'Air Force Distinguished Service Medal', class: 'decoration', branches: AIR, year: 1960, basis: 'Act of Congress, July 6, 1960',
    summary: 'This medal recognizes exceptionally meritorious service to the government in a duty of great responsibility with the Air Force or Space Force.',
    criteria: ['Awarded for exceptionally meritorious service in a duty of great responsibility.', 'It is most often awarded to senior officers.'],
    awardNames: ['Air Force Distinguished Service Medal'], unverified: [manual],
  },
  {
    slug: 'silver-star', name: 'Silver Star', class: 'decoration', branches: ALL, cfr: 12, year: 1918, basis: 'Act of Congress, July 9, 1918',
    summary: 'The Silver Star is the third-highest U.S. award for valor in combat, given for gallantry in action.',
    criteria: ['Awarded for gallantry in action against an enemy or an opposing foreign force.', 'The gallantry is of a lesser degree than the service crosses require, but it must still be performed with marked distinction.'],
    design: 'A five-pointed star with a small raised silver star at its center. The back reads “For Gallantry in Action.” The ribbon has a red center with white and blue stripes.',
    awardNames: ['Silver Star', 'Silver Star Medal'],
  },
  {
    slug: 'defense-superior-service-medal', name: 'Defense Superior Service Medal', class: 'decoration', branches: ALL, year: 1976, basis: 'Executive Order 11904',
    summary: 'The Defense Superior Service Medal recognizes superior meritorious service in a joint position of significant responsibility.',
    criteria: ['Awarded in the name of the Secretary of Defense for superior meritorious service in joint duty.', 'It ranks just above the Legion of Merit.'],
    awardNames: ['Defense Superior Service Medal'], unverified: [manual],
  },
  {
    slug: 'legion-of-merit', name: 'Legion of Merit', class: 'decoration', branches: ALL, cfr: 13, year: 1942, basis: 'Act of Congress, July 20, 1942',
    summary: 'The Legion of Merit recognizes exceptionally meritorious conduct in the performance of outstanding services.',
    criteria: ['For U.S. service members, it recognizes key individuals for service that was clearly exceptional. Normal duties for a grade or assignment do not qualify.', 'U.S. members receive it without reference to degree. Members of friendly foreign forces can receive one of four degrees: Chief Commander, Commander, Officer or Legionnaire.'],
    design: 'A white five-pointed star edged in purplish-red enamel. Thirteen white stars on blue rise from clouds at its center, with a laurel wreath and crossed arrows behind. The ribbon is purplish-red with white edges.',
    awardNames: ['Legion of Merit'],
  },
  {
    slug: 'distinguished-flying-cross', name: 'Distinguished Flying Cross', class: 'decoration', branches: ALL, cfr: 14, year: 1926, basis: 'Act of Congress, July 2, 1926',
    summary: 'The Distinguished Flying Cross recognizes heroism or extraordinary achievement during aerial flight.',
    criteria: ['Heroism must be a voluntary act above and beyond the call of duty.', 'Achievement must be so exceptional that it clearly sets the person apart.', 'Under the Army rules it is given for single acts, not for sustained operations.'],
    design: 'A bronze cross with a four-bladed propeller across it and rays forming a square behind.',
    awardNames: ['Distinguished Flying Cross'],
  },
  {
    slug: 'soldiers-medal', name: 'Soldier’s Medal', class: 'decoration', branches: ['army'], cfr: 15, year: 1926, basis: 'Act of Congress, July 2, 1926',
    summary: 'The Soldier’s Medal is the Army’s award for heroism that does not involve conflict with an enemy.',
    criteria: ['The act must involve personal danger and a voluntary risk of life, away from combat with an armed enemy.', 'It calls for the same degree of heroism as the Distinguished Flying Cross. Saving a life is not enough on its own.'],
    design: 'A bronze octagon with an eagle standing on a fasces between two groups of stars. The ribbon has blue sides and 13 narrow white and red stripes in the center.',
    awardNames: ["Soldier's Medal"],
  },
  {
    slug: 'navy-and-marine-corps-medal', name: 'Navy and Marine Corps Medal', class: 'decoration', branches: SEA, year: 1942, basis: 'Act of Congress, August 7, 1942',
    summary: 'The Navy and Marine Corps Medal is the sea services’ award for heroism that does not involve conflict with an enemy.',
    criteria: ['Awarded for heroism outside combat, usually at the risk of the person’s own life.', 'It is the sea service equal of the Soldier’s Medal and the Airman’s Medal.'],
    awardNames: ['Navy and Marine Corps Medal'], unverified: [manual],
  },
  {
    slug: 'airmans-medal', name: 'Airman’s Medal', class: 'decoration', branches: AIR, year: 1960, basis: 'Act of Congress, July 6, 1960',
    summary: 'The Airman’s Medal recognizes heroism that does not involve conflict with an enemy, usually at the risk of life.',
    criteria: ['Awarded for a heroic act, usually at the voluntary risk of life, outside combat.', 'It is the Air Force equal of the Soldier’s Medal.'],
    awardNames: ["Airman's Medal"], unverified: [manual],
  },
  {
    slug: 'coast-guard-medal', name: 'Coast Guard Medal', class: 'decoration', branches: ['coast-guard'],
    summary: 'The Coast Guard Medal recognizes heroism that does not involve conflict with an enemy.',
    criteria: ['Awarded for heroism outside combat while serving in any capacity with the Coast Guard.', 'It is the Coast Guard equal of the Soldier’s Medal.'],
    awardNames: [], unverified: [manual],
  },
  {
    slug: 'bronze-star-medal', name: 'Bronze Star Medal', class: 'decoration', branches: ALL, cfr: 16, year: 1944, basis: 'Executive Order 9419, February 4, 1944',
    summary: 'The Bronze Star Medal recognizes heroic or meritorious achievement or service in connection with military operations against an armed enemy.',
    criteria: ['It can be given for heroism, at a lesser degree than the Silver Star, or for meritorious achievement or service, at a lesser degree than the Legion of Merit.', 'It does not cover aerial flight, which has its own awards.', 'By law it is limited to service members who receive imminent danger pay.', 'A “V” device shows the medal was given for valor.'],
    design: 'A bronze five-pointed star with a smaller raised star at its center. The back reads “Heroic or Meritorious Achievement.”',
    awardNames: ['Bronze Star Medal'],
  },
  {
    slug: 'purple-heart', name: 'Purple Heart', class: 'decoration', branches: ALL, cfr: 17, year: 1782, basis: 'Established by George Washington, August 7, 1782; revived in 1932',
    summary: 'The Purple Heart is given to service members wounded or killed by enemy action.',
    criteria: ['No one is recommended for a Purple Heart. A person who meets the criteria is entitled to it.', 'The wound must be caused by an outside force or agent, need treatment by a medical officer, and be on record.', 'It also covers qualifying wounds from international terrorist attacks and from peacekeeping outside the United States after March 28, 1973, and some friendly-fire wounds.', 'Frostbite, heat stroke, accidents unrelated to enemy action and most self-inflicted wounds do not qualify.'],
    design: 'A purple heart with a bronze border and a profile of General George Washington. His coat of arms sits above it between green leaves. The back reads “For Military Merit,” and the ribbon is purple with white edges.',
    awardNames: ['Purple Heart', 'Purple Heart Medal'], unverified: [closed('Later rules, including those on brain injuries and attacks inspired by foreign terrorist groups,')],
  },
  {
    slug: 'meritorious-service-medal', name: 'Meritorious Service Medal', class: 'decoration', branches: ALL, cfr: 18, year: 1969, basis: 'Executive Order 11448, January 16, 1969',
    summary: 'The Meritorious Service Medal recognizes outstanding achievement or service outside combat.',
    criteria: ['Awarded for outstanding meritorious achievement or service in a non-combat area after January 16, 1969.', 'Under the Army rules, since September 11, 2001 it can also recognize non-combat achievement in a combat area.'],
    design: 'A bronze medal with six rays rising from a five-pointed star, and an eagle standing on two laurel branches in front.',
    awardNames: ['Meritorious Service Medal'],
  },
  {
    slug: 'air-medal', name: 'Air Medal', class: 'decoration', branches: ALL, cfr: 19, year: 1942, basis: 'Executive Order 9158, May 11, 1942',
    summary: 'The Air Medal recognizes heroism or meritorious achievement during aerial flight.',
    criteria: ['It can be given for a single act of merit or heroism, or for sustained meritorious service in flight.', 'It is a lesser award than the Distinguished Flying Cross.', 'The Army uses numerals on the ribbon to show later awards.'],
    design: 'A bronze compass rose carrying a flying eagle with lightning flashes in its talons. The ribbon is ultramarine blue and golden orange.',
    awardNames: ['Air Medal'],
  },
  {
    slug: 'aerial-achievement-medal', name: 'Aerial Achievement Medal', class: 'decoration', branches: AIR, year: 1988,
    summary: 'The Aerial Achievement Medal recognizes sustained meritorious achievement in flight by Air Force and Space Force members.',
    criteria: ['Awarded for sustained meritorious achievement while taking part in aerial flight.'],
    awardNames: ['Air Force Aerial Achievement Medal', 'Aerial Achievement Medal'], unverified: [manual],
  },
  {
    slug: 'army-commendation-medal', name: 'Army Commendation Medal', class: 'decoration', branches: ['army'], cfr: 20, year: 1945, basis: 'War Department Circular 377, December 18, 1945',
    summary: 'The Army Commendation Medal (ARCOM) recognizes heroism, extraordinary achievement or meritorious service with the Army.',
    criteria: ['It can recognize valor at a lesser degree than the Bronze Star Medal, or non-combat heroism that does not meet the standard for the Soldier’s Medal.', 'General officers cannot receive it.'],
    design: 'A bronze hexagon with an eagle holding three crossed arrows and a shield on its breast. The ribbon is green with white stripes.',
    awardNames: ['Army Commendation Medal'],
  },
  {
    slug: 'navy-and-marine-corps-commendation-medal', name: 'Navy and Marine Corps Commendation Medal', class: 'decoration', branches: SEA,
    summary: 'This medal recognizes heroism, meritorious achievement or meritorious service by Sailors and Marines.',
    criteria: ['Awarded for heroic or meritorious achievement or service at a lesser degree than higher decorations require.'],
    awardNames: ['Navy and Marine Corps Commendation Medal'], unverified: [manual],
  },
  {
    slug: 'air-and-space-commendation-medal', name: 'Air and Space Commendation Medal', class: 'decoration', branches: AIR, year: 1958,
    summary: 'The Air and Space Commendation Medal, formerly the Air Force Commendation Medal, recognizes outstanding achievement, meritorious service or acts of courage.',
    criteria: ['Awarded for outstanding achievement, meritorious service or an act of courage that does not meet the standard for a higher award.'],
    awardNames: ['Air Force Commendation Medal', 'Air and Space Commendation Medal'], unverified: [manual],
  },
  {
    slug: 'coast-guard-commendation-medal', name: 'Coast Guard Commendation Medal', class: 'decoration', branches: ['coast-guard'],
    summary: 'The Coast Guard Commendation Medal recognizes heroic or meritorious achievement or service with the Coast Guard.',
    criteria: ['Awarded for heroic or meritorious achievement or service at a lesser degree than higher decorations require.'],
    awardNames: [], unverified: [manual],
  },
  {
    slug: 'joint-service-achievement-medal', name: 'Joint Service Achievement Medal', class: 'decoration', branches: ALL, year: 1983,
    summary: 'The Joint Service Achievement Medal recognizes outstanding performance of duty or meritorious achievement on a joint assignment.',
    criteria: ['Awarded in the name of the Secretary of Defense for achievement on joint duty, at a lesser degree than the Joint Service Commendation Medal.'],
    awardNames: ['Joint Service Achievement Medal'], unverified: [manual],
  },
  {
    slug: 'army-achievement-medal', name: 'Army Achievement Medal', class: 'decoration', branches: ['army'], cfr: 21, year: 1981, basis: 'Secretary of the Army, April 10, 1981',
    summary: 'The Army Achievement Medal (AAM) recognizes meritorious service or achievement at a lesser degree than the Army Commendation Medal.',
    criteria: ['Awarded for non-combat service or achievement after August 1, 1981.', 'General officers cannot receive it.'],
    design: 'A bronze octagon with elements of the Department of the Army plaque and the date 1775. The back reads “For Military Achievement.”',
    awardNames: ['Army Achievement Medal'],
  },
  {
    slug: 'air-and-space-achievement-medal', name: 'Air and Space Achievement Medal', class: 'decoration', branches: AIR, year: 1980,
    summary: 'The Air and Space Achievement Medal, formerly the Air Force Achievement Medal, recognizes outstanding achievement or meritorious service.',
    criteria: ['Awarded for achievement or service at a lesser degree than the Air and Space Commendation Medal.'],
    awardNames: ['Air Force Achievement Medal', 'Air and Space Achievement Medal'], unverified: [manual],
  },
  {
    slug: 'coast-guard-achievement-medal', name: 'Coast Guard Achievement Medal', class: 'decoration', branches: ['coast-guard'],
    summary: 'The Coast Guard Achievement Medal recognizes professional or leadership achievement by Coast Guard members.',
    criteria: ['Awarded for achievement at a lesser degree than the Coast Guard Commendation Medal.'],
    awardNames: [], unverified: [manual],
  },
  {
    slug: 'combat-action-medal', name: 'Air Force Combat Action Medal', class: 'decoration', branches: AIR, year: 2007,
    summary: 'The Combat Action Medal recognizes Air Force and Space Force members who took an active part in ground or air combat.',
    criteria: ['The member must have actively taken part in combat, under direct and hostile fire or while personally engaging hostile forces.'],
    awardNames: ['Air Force Combat Action Medal', 'Combat Action Medal'], unverified: [manual],
  },

  // ─── Campaign and expeditionary medals ──────────────────────────────────────
  {
    slug: 'inherent-resolve-campaign-medal', name: 'Inherent Resolve Campaign Medal', class: 'campaign', branches: ALL, year: 2016, basis: 'Executive Order 13723, March 30, 2016',
    summary: 'This medal recognizes service in Iraq, Syria and nearby waters and airspace during Operation Inherent Resolve.',
    criteria: ['Eligibility starts on June 15, 2014.', 'The usual standard is 30 consecutive or 60 non-consecutive days in the area. Combat, or a wound that needs evacuation, can qualify sooner.'],
    awardNames: ['Inherent Resolve Campaign Medal'], unverified: [closed('The time requirement, area and end date')],
  },
  {
    slug: 'iraq-campaign-medal', name: 'Iraq Campaign Medal', class: 'campaign', branches: ALL, cfr: 30, year: 2004, basis: 'Public Law 108-234 and Executive Order 13363',
    summary: 'The Iraq Campaign Medal recognizes service in Iraq, its airspace and its nearby waters during Operation Iraqi Freedom and Operation New Dawn.',
    criteria: ['Eligibility starts on March 19, 2003, and ended on December 31, 2011.', 'Members must serve 30 consecutive or 60 non-consecutive days in the area. Engaging in combat qualifies regardless of time there.', 'The same service cannot earn both this and the Global War on Terrorism Expeditionary Medal.'],
    awardNames: ['Iraq Campaign Medal'], unverified: [closed('The end date and Operation New Dawn coverage')],
  },
  {
    slug: 'afghanistan-campaign-medal', name: 'Afghanistan Campaign Medal', class: 'campaign', branches: ALL, cfr: 29, year: 2004, basis: 'Public Law 108-234 and Executive Order 13363',
    summary: 'The Afghanistan Campaign Medal recognizes service in Afghanistan or its airspace during operations there.',
    criteria: ['Eligibility starts on October 24, 2001, and ended on August 30, 2021.', 'Members must serve 30 consecutive or 60 non-consecutive days in the area. Engaging in combat qualifies regardless of time there.', 'The same service cannot earn both this and the Global War on Terrorism Expeditionary Medal.'],
    awardNames: ['Afghanistan Campaign Medal'], unverified: [closed('The end date')],
  },
  {
    slug: 'global-war-on-terrorism-expeditionary-medal', name: 'Global War on Terrorism Expeditionary Medal', class: 'campaign', branches: ALL, cfr: 31, year: 2003, basis: 'Executive Order 13289, March 12, 2003',
    summary: 'This medal recognizes deployment abroad for approved operations in the Global War on Terrorism.',
    criteria: ['It covers approved operations on or after September 11, 2001.', 'The Secretary of Defense sets the area for each operation. Service inside the United States does not qualify.'],
    awardNames: ['Global War on Terrorism Expeditionary Medal'], unverified: [closed('The list of approved operations')],
  },
  {
    slug: 'kosovo-campaign-medal', name: 'Kosovo Campaign Medal', class: 'campaign', branches: ALL, cfr: 28, year: 2000, basis: 'Executive Order 13154, May 3, 2000',
    summary: 'The Kosovo Campaign Medal recognizes service in, or in direct support of, operations in Kosovo.',
    criteria: ['The Kosovo Air Campaign ran from March 24 to June 10, 1999.', 'The Kosovo Defense Campaign began on June 11, 1999.'],
    awardNames: ['Kosovo Campaign Medal'], unverified: [closed('The end date of the Kosovo Defense Campaign')],
  },
  {
    slug: 'southwest-asia-service-medal', name: 'Southwest Asia Service Medal', class: 'campaign', branches: ALL, cfr: 27, year: 1991, basis: 'Executive Order 12754, March 12, 1991',
    summary: 'This medal recognizes service in and around the Persian Gulf during and after the Gulf War.',
    criteria: ['It covers August 2, 1990 to November 30, 1995.', 'The area includes Iraq, Kuwait, Saudi Arabia, Oman, Bahrain, Qatar, the United Arab Emirates and nearby waters.', 'Support from Israel, Egypt, Turkey, Syria or Jordan counts from January 17 to April 11, 1991.'],
    awardNames: ['Southwest Asia Service Medal'],
  },
  {
    slug: 'vietnam-service-medal', name: 'Vietnam Service Medal', class: 'campaign', branches: ALL, cfr: 26, year: 1965, basis: 'Executive Order 11231, July 8, 1965',
    summary: 'The Vietnam Service Medal recognizes service in Vietnam, or direct support from Thailand, Laos or Cambodia.',
    criteria: ['It covers service after July 3, 1965 through March 28, 1973.', 'One day with a participating unit or naval vessel can qualify, as can flying as crew on a supporting mission. Temporary duty usually needs 30 consecutive or 60 non-consecutive days.', 'No one receives more than one award of this medal.'],
    awardNames: ['Vietnam Service Medal'],
  },
  {
    slug: 'armed-forces-expeditionary-medal', name: 'Armed Forces Expeditionary Medal', class: 'campaign', branches: ALL, cfr: 25, year: 1961, basis: 'Executive Order 10977, December 4, 1961',
    summary: 'This medal recognizes U.S. military operations, direct support of the United Nations, and help for friendly nations.',
    criteria: ['It covers qualifying service after July 1, 1958.', 'Members usually need 30 consecutive days in the area, or the whole operation if it was shorter. Combat or equally hazardous duty qualifies regardless of time.'],
    awardNames: ['Armed Forces Expeditionary Medal'],
  },
  {
    slug: 'korean-service-medal', name: 'Korean Service Medal', class: 'campaign', branches: ALL, cfr: 44, year: 1950, basis: 'Executive Order 10179, November 8, 1950',
    summary: 'The Korean Service Medal recognizes service in or directly supporting operations in Korea during the Korean War.',
    criteria: ['It covers June 27, 1950 to July 27, 1954.', 'Service could be on permanent assignment, or on temporary duty for 30 consecutive or 60 non-consecutive days.', 'A bronze service star is worn for each campaign.'],
    awardNames: ['Korean Service Medal'],
  },
  {
    slug: 'european-african-middle-eastern-campaign-medal', name: 'European-African-Middle Eastern Campaign Medal', class: 'campaign', branches: ALL, cfr: 48, year: 1942, basis: 'Executive Order 9265',
    summary: 'This World War II medal recognizes service in the European, African and Middle Eastern theater.',
    criteria: ['It covers December 7, 1941 to November 8, 1945.', 'A bronze service star is worn for each campaign.'],
    awardNames: ['European-African-Middle Eastern Campaign Medal'],
  },
  {
    slug: 'asiatic-pacific-campaign-medal', name: 'Asiatic-Pacific Campaign Medal', class: 'campaign', branches: ALL, cfr: 49, year: 1942, basis: 'Executive Order 9265',
    summary: 'This World War II medal recognizes service in the Asiatic-Pacific theater.',
    criteria: ['It covers December 7, 1941 to March 2, 1946.', 'Service could be on permanent assignment, or as a passenger or on temporary duty for 30 consecutive or 60 non-consecutive days. Decorated or certified combat service also qualifies.', 'A bronze service star is worn for each campaign.'],
    awardNames: ['Asiatic-Pacific Campaign Medal'],
  },
  {
    slug: 'american-campaign-medal', name: 'American Campaign Medal', class: 'campaign', branches: ALL, cfr: 50, year: 1942, basis: 'Executive Order 9265',
    summary: 'This World War II medal recognizes service in the American theater.',
    criteria: ['It covers December 7, 1941 to March 2, 1946.', 'One total year inside the continental United States qualifies. So does permanent assignment outside it.'],
    awardNames: ['American Campaign Medal'],
  },
  {
    slug: 'marine-corps-expeditionary-medal', name: 'Marine Corps Expeditionary Medal', class: 'campaign', branches: ['marine-corps'], year: 1919,
    summary: 'This medal recognizes Marines who landed on foreign territory and took part in operations against armed opposition when no other campaign medal applied.',
    criteria: ['It is awarded for approved expeditions that have no campaign medal of their own.'],
    awardNames: ['Marine Corps Expeditionary Medal'], unverified: [manual],
  },
  {
    slug: 'navy-expeditionary-medal', name: 'Navy Expeditionary Medal', class: 'campaign', branches: ['navy'], year: 1936,
    summary: 'This medal recognizes Sailors who took part in operations against armed opposition on foreign territory when no other campaign medal applied.',
    criteria: ['It is awarded for approved expeditions that have no campaign medal of their own.'],
    awardNames: ['Navy Expeditionary Medal'], unverified: [manual],
  },
  {
    slug: 'china-service-medal', name: 'China Service Medal', class: 'campaign', branches: ['navy', 'marine-corps', 'coast-guard'], year: 1940,
    summary: 'The China Service Medal recognizes sea service operations in and around China before and after World War II.',
    criteria: ['It covers two separate periods of service in China, one either side of World War II.'],
    awardNames: ['China Service Medal'], unverified: [manual],
  },
  {
    slug: 'remote-combat-effects-campaign-medal', name: 'Remote Combat Effects Campaign Medal', class: 'campaign', branches: AIR, year: 2019,
    summary: 'This medal recognizes Air Force and Space Force members who directly affected combat operations from a remote location.',
    criteria: ['It is for members whose duties had a direct effect on combat while they were based outside the combat zone.'],
    awardNames: ['Remote Combat Effects Campaign Medal'], unverified: [manual],
  },
  {
    slug: 'air-and-space-campaign-medal', name: 'Air and Space Campaign Medal', class: 'campaign', branches: AIR, year: 2002,
    summary: 'This medal recognizes members who directly supported a significant U.S. combat operation from outside the combat zone.',
    criteria: ['It is for direct support of combat operations from outside the area of operations.'],
    awardNames: ['Air and Space Campaign Medal'], unverified: [manual],
  },

  // ─── Service and conduct medals ─────────────────────────────────────────────
  {
    slug: 'prisoner-of-war-medal', name: 'Prisoner of War Medal', class: 'service', branches: ALL, cfr: 22, year: 1985, basis: 'Public Law 99-145, November 8, 1985',
    summary: 'This medal recognizes anyone taken prisoner and held captive while serving with the U.S. Armed Forces after April 5, 1917.',
    criteria: ['The person must have been captured during a conflict with an enemy or opposing force, or held by hostile foreign forces in comparable circumstances.', 'Conduct in captivity has to have followed the Code of Conduct.', 'It can be awarded posthumously. Service stars show later awards.'],
    awardNames: ['Prisoner of War Medal'],
  },
  {
    slug: 'army-good-conduct-medal', name: 'Army Good Conduct Medal', class: 'service', branches: ['army'], cfr: 37, year: 1941, basis: 'Executive Order 8809, June 28, 1941',
    summary: 'This medal recognizes enlisted soldiers for exemplary behavior, efficiency and fidelity over a period of active service.',
    criteria: ['It is selective. No one is entitled to it until their immediate commander approves it and orders are published.', 'It is for enlisted soldiers on continuous active federal service.'],
    awardNames: ['Army Good Conduct Medal'], unverified: [closed('The current length of the qualifying period')],
  },
  {
    slug: 'combat-readiness-medal', name: 'Combat Readiness Medal', class: 'service', branches: AIR, year: 1964,
    summary: 'This medal recognizes Air Force and Space Force members for sustained combat readiness.',
    criteria: ['It is for members who hold a qualifying combat-ready or mission-ready status for a set period.'],
    awardNames: ['Combat Readiness Medal'], unverified: [manual],
  },
  {
    slug: 'national-defense-service-medal', name: 'National Defense Service Medal', class: 'service', branches: ALL, cfr: 23, year: 1953, basis: 'Executive Order 10448, April 22, 1953',
    summary: 'This medal recognizes honorable active service during four set periods of national emergency.',
    criteria: ['The periods start on June 27, 1950, January 1, 1961, August 2, 1990 and September 11, 2001.', 'The first three ended on July 27, 1954, August 14, 1974 and November 30, 1995.', 'The fourth ended on December 31, 2022.'],
    awardNames: ['National Defense Service Medal'], unverified: [closed('The December 31, 2022 end date')],
  },
  {
    slug: 'global-war-on-terrorism-service-medal', name: 'Global War on Terrorism Service Medal', class: 'service', branches: ALL, cfr: 32, year: 2003, basis: 'Executive Order 13289, March 12, 2003',
    summary: 'This medal recognizes support of Global War on Terrorism operations outside the expeditionary medal’s areas.',
    criteria: ['It covers approved operations on or after September 11, 2001.', 'Members must support an approved operation for 30 consecutive or 60 non-consecutive days, or meet one of the exceptions.'],
    awardNames: ['Global War on Terrorism Service Medal'], unverified: [closed('Current eligibility rules, which have been narrowed since 2008,')],
  },
  {
    slug: 'korea-defense-service-medal', name: 'Korea Defense Service Medal', class: 'service', branches: ALL, cfr: 33, year: 2002, basis: 'National Defense Authorization Act for Fiscal Year 2003, section 543',
    summary: 'This medal recognizes service in defense of South Korea since July 28, 1954.',
    criteria: ['Members must serve 30 consecutive or 60 non-consecutive days in South Korea or its nearby waters or airspace, or meet one of the exceptions.', 'Eligibility starts the day after the Korean Service Medal’s ended.'],
    awardNames: ['Korea Defense Service Medal', 'Korean Defense Service Medal'], unverified: [closed('That eligibility is still open')],
  },
  {
    slug: 'armed-forces-service-medal', name: 'Armed Forces Service Medal', class: 'service', branches: ALL, cfr: 34, year: 1996, basis: 'Executive Order 12985, January 11, 1996',
    summary: 'This medal recognizes significant U.S. military operations that met no armed opposition, such as peacekeeping.',
    criteria: ['It covers qualifying operations after June 1, 1992.', 'There must have been no foreign armed opposition or imminent threat of hostile action.'],
    awardNames: ['Armed Forces Service Medal'],
  },
  {
    slug: 'humanitarian-service-medal', name: 'Humanitarian Service Medal', class: 'service', branches: ALL, cfr: 35, year: 1977, basis: 'Executive Order 11965, January 19, 1977',
    summary: 'This medal recognizes hands-on work in an approved humanitarian operation, such as disaster relief.',
    criteria: ['It covers approved operations after April 1, 1975.', 'Members must take part directly, at the site of the operation. Domestic disturbances involving law enforcement do not qualify.'],
    awardNames: ['Humanitarian Service Medal'],
  },
  {
    slug: 'military-outstanding-volunteer-service-medal', name: 'Military Outstanding Volunteer Service Medal', class: 'service', branches: ALL, cfr: 36, year: 1993, basis: 'Executive Order 12830, January 9, 1993',
    summary: 'This medal recognizes sustained and outstanding volunteer work in the community.',
    criteria: ['The service must be sustained, significant and produce real results. A single act does not qualify.', 'There is no fixed number of hours. Going to club meetings or social events does not count.'],
    awardNames: ['Military Outstanding Volunteer Service Medal'],
  },
  {
    slug: 'armed-forces-reserve-medal', name: 'Armed Forces Reserve Medal', class: 'service', branches: ALL, cfr: 43, year: 1950, basis: 'Executive Order 10163',
    summary: 'This medal recognizes honorable service in the Guard or Reserve.',
    criteria: ['The long-service award takes 10 years of qualifying service within 12 consecutive years.', 'Since July 1, 1949, each year needs at least 50 retirement points.'],
    awardNames: ['Armed Forces Reserve Medal'],
  },
  {
    slug: 'antarctica-service-medal', name: 'Antarctica Service Medal', class: 'service', branches: ALL, cfr: 24, year: 1960, basis: 'Public Law 86-600',
    summary: 'This medal recognizes service with U.S. expeditions and operations in Antarctica.',
    criteria: ['It covers qualifying service after January 2, 1946.', 'Service members and civilians can both qualify, including the crews of supporting ships and aircraft.'],
    awardNames: ['Antarctica Service Medal'],
  },
  {
    slug: 'navy-arctic-service-medal', name: 'Navy Arctic Service Medal', class: 'service', branches: SEA,
    summary: 'This award, listed by the sea services as the Navy Arctic Service Ribbon, recognizes Sailors and Marines who served in the Arctic.',
    criteria: ['It is for qualifying service north of the Arctic Circle.'],
    awardNames: ['Navy Arctic Service Ribbon'], unverified: [manual],
  },
  {
    slug: 'nuclear-deterrence-operations-service-medal', name: 'Nuclear Deterrence Operations Service Medal', class: 'service', branches: AIR, year: 2014,
    summary: 'This medal recognizes direct support of the nuclear deterrence mission.',
    criteria: ['It is for members whose duties directly support nuclear deterrence operations.'],
    awardNames: ['Nuclear Deterrence Operations Service Medal'], unverified: [manual],
  },
  {
    slug: 'medal-for-humane-action', name: 'Medal for Humane Action', class: 'service', branches: ALL, cfr: 45, year: 1949, basis: 'Act of Congress, July 20, 1949',
    summary: 'This medal recognizes service in, or direct support of, the Berlin Airlift.',
    criteria: ['It needed at least 120 days of service between June 26, 1948 and September 30, 1949.', 'Anyone who died because of the airlift could receive it regardless of time served, if otherwise eligible.'],
    design: 'A C-54 airplane seen from above, inside a wreath of wheat.',
    awardNames: ['Medal for Humane Action'],
  },
  {
    slug: 'army-of-occupation-medal', name: 'Army of Occupation Medal', class: 'service', branches: ['army'], cfr: 46, year: 1946, basis: 'War Department General Orders 32, 1946',
    summary: 'This medal recognizes 30 consecutive days with occupation forces after World War II.',
    criteria: ['It needed 30 consecutive days at a normal post of duty.', 'Dates depended on the place. Germany (except Berlin) ran from May 9, 1945 to May 5, 1955, and Berlin from May 9, 1945 to October 2, 1990.', 'In Germany, Austria and Berlin, service between May 9 and November 8, 1945 counts only with an earlier European-African-Middle Eastern Campaign Medal.'],
    awardNames: ['Army of Occupation Medal'],
  },
  {
    slug: 'navy-occupation-service-medal', name: 'Navy Occupation Service Medal', class: 'service', branches: ['navy', 'marine-corps', 'coast-guard'], year: 1947,
    summary: 'This medal recognizes sea service members who took part in the occupation of enemy territory after World War II.',
    criteria: ['It is for qualifying occupation duty in Europe or Asia after World War II.'],
    awardNames: ['Navy Occupation Service Medal'], unverified: [manual],
  },
  {
    slug: 'world-war-ii-victory-medal', name: 'World War II Victory Medal', class: 'service', branches: ALL, cfr: 47, year: 1945, basis: 'Act of Congress, July 6, 1945',
    summary: 'This medal recognizes service at any time from December 7, 1941 to December 31, 1946.',
    criteria: ['Any qualifying service between those dates counts, both dates included.'],
    design: 'The figure of Liberation looks toward the dawn, with one foot on a war god’s helmet and a broken sword in her hands. The ribbon has a red center with a double rainbow on each side.',
    awardNames: ['World War II Victory Medal'],
  },
  {
    slug: 'american-defense-service-medal', name: 'American Defense Service Medal', class: 'service', branches: ALL, cfr: 52, year: 1941, basis: 'Executive Order 8808',
    summary: 'This medal recognizes service in the period before the United States entered World War II.',
    criteria: ['It covers September 8, 1939 to December 7, 1941.', 'Under the Army rules, the orders to active duty had to be for 12 months or longer.', 'A “Foreign Service” clasp shows service outside the continental United States.'],
    design: 'A female Grecian figure raises a sword and holds a war shield, standing on an oak branch under the words “American Defense.”',
    awardNames: ['American Defense Service Medal'],
  },
  {
    slug: 'womens-army-corps-service-medal', name: 'Women’s Army Corps Service Medal', class: 'service', branches: ['army'], cfr: 51, year: 1943, basis: 'Executive Order 9365',
    summary: 'This medal recognizes women who served in both the Women’s Army Auxiliary Corps and the Women’s Army Corps in World War II.',
    criteria: ['Service in the Auxiliary Corps had to fall between July 10, 1942 and August 31, 1943.', 'Service in the Women’s Army Corps had to fall between September 1, 1943 and September 2, 1945.'],
    design: 'The head of Pallas Athene in profile over a sheathed sword crossed with oak leaves and a palm branch. The ribbon is moss green with gold edges.',
    awardNames: ["Women's Army Corps Service Medal"],
  },
  {
    slug: 'army-of-occupation-of-germany-medal', name: 'Army of Occupation of Germany Medal', class: 'service', branches: ALL, cfr: 53, year: 1941, basis: 'Act of Congress, November 21, 1941',
    summary: 'This medal recognizes occupation service in Germany or Austria-Hungary after World War I.',
    criteria: ['It covers November 12, 1918 to July 11, 1923.'],
    design: 'A profile of General John J. Pershing encircled by four stars. The back shows an eagle on the Castle Ehrenbreitstein.',
    awardNames: ['Army of Occupation of Germany Medal'],
  },
  {
    slug: 'world-war-i-victory-medal', name: 'World War I Victory Medal', class: 'service', branches: ALL, cfr: 54, year: 1919, basis: 'War Department General Orders 48, 1919',
    summary: 'This medal recognizes U.S. service during World War I, including expeditions to Russia.',
    criteria: ['It covers April 6, 1917 to November 11, 1918.', 'Service with the expeditions to European Russia (to August 5, 1919) and Siberia (to April 1, 1920) also counts.'],
    design: 'A winged Victory facing forward. The back reads “The Great War for Civilization.” The ribbon is two rainbows joined at the red.',
    awardNames: ['World War I Victory Medal'],
  },
  {
    slug: 'mexican-border-defense-medal', name: 'Mexican Border Defense Medal', class: 'service', branches: ALL, year: 2025,
    summary: 'This medal recognizes service members who supported operations along the U.S. border with Mexico.',
    criteria: ['It is for qualifying support of border operations.'],
    awardNames: ['Mexican Border Defense Medal'], unverified: [closed('The start date, area and time requirement')],
  },
];

/** Fact sources for one medal page. */
export const medalSources = (m: Medal): Source[] => (m.cfr
  ? [{ label: `32 CFR § 578.${m.cfr}, ${m.name} (July 1, 2008 edition)`, url: 'https://www.govinfo.gov/content/pkg/CFR-2008-title32-vol3/xml/CFR-2008-title32-vol3-part578.xml' }]
  : []);

export const medalsProvenance: Provenance = {
  verified: '2026-11-30',
  sources: [
    { label: '32 CFR Part 578, Decorations, Medals, Ribbons, and Similar Devices (July 1, 2008 edition)', url: 'https://www.govinfo.gov/content/pkg/CFR-2008-title32-vol3/xml/CFR-2008-title32-vol3-part578.xml' },
  ],
  notes: 'Army and joint award criteria come from the 2008 edition of the federal regulation, which is no longer in the current Code of Federal Regulations. Current DoD and service award manuals may differ.',
  unverified: [],
};
