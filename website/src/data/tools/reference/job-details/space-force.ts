import type { JobDetail } from '../../job-pages';

/**
 * Original write-ups, keyed by `${category}|${code}` (never by code alone: see job-pages.ts).
 * `src` is where the facts came from; `facts` are copied by script from DA Pam 611-21.
 */
export const details: Record<string, JobDetail> = {
  "enlisted|5I0X1": {"summary":"Guardians in this job pull together raw information from many sources around the world to spot emerging threats in space. Their checked and combined findings support missions from early planning through the end.","duties":["Gather raw data and judge which information is useful","Combine findings from several sources into intelligence products","Track new threats in the space domain","Work with other intelligence fields to keep the operational picture complete","Brief commanders on current findings and likely developments"],"src":"earlier"},
  "officer|13S": {"summary":"Satellites, space surveillance and missile warning systems are under the direction of these Space Force officers. They plan and lead operations that protect the U.S. advantage in space and support national security.","duties":["Command and control operations in space","Direct the management of satellite constellations","Lead the crews that run surveillance and missile warning systems","Write plans and procedures for space operations","Coordinate with the other services and intelligence personnel"],"src":"earlier"},
  "officer|14N": {"summary":"These officers run the Space Force's intelligence effort, from collecting information to putting finished analysis in commanders' hands. Their teams look for both threats and opportunities in space.","duties":["Direct the collection and analysis of intelligence","Oversee the making of intelligence products","Brief senior leaders on what their teams have found","Manage intelligence staff and resources","Work with partners and intelligence agencies on support for space operations"],"src":"earlier"},
};
