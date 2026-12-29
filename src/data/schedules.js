/* When each curated listing's first step runs, as data.
 *
 * The words stay on the listing (`firstStep.when`); this is the same thing in
 * a form that can become a date. Read by src/schedule.js, which explains what
 * each field does and how sure a schedule has to be before it shows a date.
 *
 *   days      the days it runs: sun mon tue wed thu fri sat
 *   part      morning, afternoon or evening, when the words say one
 *   at, end   start and end, 24-hour, local to the city. Only from the
 *             organisation's own page, with `source` and `checked`.
 *   every     'month' with `nth` (1-4, or -1 for the last) for a monthly day
 *   months    the months it runs, 1-12, when a season is known
 *   loose     "most weekends", "several evenings", "check the calendar": no
 *             date is claimed, but the days are still offered to pick from
 *   seasonal  runs in a season the words do not pin to months: no date
 *   null      the words name no day ("terms through the year"): nothing
 *
 * Every listing has an entry, null included, and the test suite checks it, so
 * a new listing cannot arrive without someone deciding what goes here. The
 * comment on each line is its `when` at the time, to check the two agree.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./core.js');
  var S = FYC.schedule || require('../schedule.js');

  S.attach({

    // atx
    'atx-parks': { days: ['sun','sat'], part: 'morning' },  // Weekend mornings, year-round
    'atx-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Most days, including evenings and weekends
    'atx-library': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'atx-hackerspace': null,  // Open nights and classes - check the calendar
    'atx-openaustin': null,  // Regular evening sessions
    'atx-keepbeautiful': { days: ['sun','sat'], part: 'morning', loose: true },  // Weekend mornings, most weeks
    'atx-hideout': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true, seasonal: true },  // Shows most nights; classes in terms
    'atx-runners': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekday evenings and weekend mornings
    'atx-allgo': null,  // Events through the month
    'atx-sfc': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Markets on weekends; classes through the week
    'atx-bikeaustin': null,  // Rides most weeks; dates are on the calendar
    'atx-creativereuse': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Shifts through the week; check the volunteer page
    'atx-pets-alive': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts daily
    'atx-afs': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights; events year-round
    'atx-zen': { days: ['sat'], at: '08:00', end: '09:00', checked: '2026-12-19', source: 'https://austinzencenter.org/beginners-instruction/' },  // Weekly sittings plus newcomer sessions
    'atx-swing': { days: ['thu'], at: '20:15', checked: '2026-12-19', source: 'https://www.austinswingsyndicate.org/weekly-dancing' },  // Weekly dance night - check the site for the current night
    'atx-ultimate': null,  // Seasonal leagues; pickup year-round
    'atx-yellowbike': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Open shop several evenings a week
    'atx-myco': null,  // Forays after rain; workshops through the year
    'atx-moha': null,  // Events through the month
    'atx-batrefuge': null,  // Varies - ask what they need
    'atx-emeraldtavern': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Open play daily; game nights through the week
    'atx-ausome': { days: ['mon','tue','wed','thu','fri'], loose: true, seasonal: true },  // Semester commitment, one weekday class a week

    // bos
    'bos-np': { days: ['wed'], at: '06:30', checked: '2026-12-19', source: 'https://november-project.com/boston/' },  // Wednesday mornings (check the site for this week's location)
    'bos-gbfb': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Day and evening shifts most days
    'bos-bostoncares': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Projects daily, including evenings and weekends
    'bos-artisans': null,  // Tours and classes through the month
    'bos-bpl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily, including evenings and weekends
    'bos-cyclists': null,  // Rides and events through the riding season
    'bos-amc': { days: ['sun','sat'], loose: true },  // Trips year-round, most on weekends
    'bos-mspca': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'bos-improvasylum': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true, seasonal: true },  // Shows most nights; classes in terms
    'bos-massaudubon': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Weekend and weekday mornings, best in spring and fall
    'bos-cmcb': null,  // Terms start a few times a year
    'bos-cimc': null,  // Sittings most weeks; courses through the year
    'bos-brattle': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights
    'bos-theateroffensive': null,  // Programmes and performances through the year
    'bos-swing': { days: ['fri'], at: '20:00', loose: true, checked: '2026-12-19', source: 'https://www.bostonswingcentral.org/fridays/' },  // Weekly dance night - check the site
    'bos-buda': null,  // Seasonal leagues, spring through fall plus indoor winter
    'bos-myco': null,  // Forays through the season; meetings monthly
    'bos-bikesnotbombs': { days: ['sat'], at: '13:00', end: '16:00', months: [4,5,6,7,8,9,10], loose: true, checked: '2026-12-19', source: 'https://bikesnotbombs.org/volunteer/' },  // Saturday afternoons, weekly April to October; twice a month in winter
    'bos-recordco': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Rooms bookable daily; events through the month
    'bos-growingcenter': null,  // Work sessions and festivals through the growing season
    'bos-athenaeum': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Tours and events through the week
    'bos-boylston': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening' },  // Club nights through the week

    // chi
    'chi-hacknight': { days: ['tue'], at: '19:00', end: '22:00', checked: '2026-12-19', source: 'https://chihacknight.org/' },  // Tuesday evenings, weekly
    'chi-cares': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Projects most days and weekends
    'chi-foodDepository': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Morning, afternoon and some evening shifts
    'chi-psone': null,  // Open house Tuesdays at 8pm, weekly
    'chi-activetrans': null,  // Events through the riding season
    'chi-openlands': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings in season
    'chi-cara': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekend mornings and weekday evenings
    'chi-centeronhalsted': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Programs daily
    'chi-cpl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'chi-parkdistrict': null,  // Seasonal registration - check dates
    'chi-cic': { days: ['sun','sat'], loose: true, seasonal: true },  // Shows most weekends; classes in terms
    'chi-chicagoriver': { days: ['sun','sat'], part: 'morning', loose: true, seasonal: true },  // Spring through fall, mostly weekend mornings
    'chi-paws': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Orientations monthly; shifts daily
    'chi-filmmakers': null,  // Classes and screenings through the year
    'chi-zlmc': { days: ['sun'], at: '08:15', end: '11:00', checked: '2026-12-19', source: 'https://www.zlmc.org/sunday-morning-zen' },  // Weekly sittings plus intro courses
    'chi-oldtown': null,  // Terms start several times a year
    'chi-garfield': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Open most days; volunteer programmes year-round
    'chi-plant': null,  // Markets and volunteer days through the year
    'chi-experimentalstation': { days: ['sat'], at: '10:00', end: '12:00', loose: true, checked: '2026-12-19', source: 'https://experimentalstation.org/blackstone' },  // Weekday afternoons and Saturdays
    'chi-sweetwater': null,  // Workdays and events through the growing season
    'chi-myco': null,  // Forays through the warmer months
    'chi-chesscenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Open play most evenings; check the calendar

    // dc
    'dc-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Day, evening and weekend shifts
    'dc-dcpl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'dc-novalabs': null,  // Open houses and classes through the month
    'dc-waba': null,  // Classes and rides most weeks in season
    'dc-dccenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Groups most days, mostly evenings
    'dc-hra': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'dc-wit': { days: ['sun','sat'], loose: true, seasonal: true },  // Shows most weekends; classes in terms
    'dc-rockcreek': { days: ['sun','sat'], part: 'morning' },  // Weekend mornings, year-round
    'dc-levine': null,  // Terms start a few times a year
    'dc-imcw': null,  // Weekly sittings; courses through the year
    'dc-caseytrees': null,  // Spring and fall planting seasons
    'dc-frontrunners': null,  // Several runs a week; check the schedule
    'dc-anacostia': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings through the season
    'dc-afisilver': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Screenings daily; festivals through the year
    'dc-glenecho': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Several nights a week, year-round
    'dc-wafc': null,  // Seasonal leagues; pickup year-round
    'dc-bikehouse': { days: ['sun','sat'], loose: true },  // Weekend clinics - check the site for locations
    'dc-maw': null,  // Forays through the season; meetings monthly
    'dc-commongood': null,  // Volunteer hours through the growing season
    'dc-hillcenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Events most days
    'dc-labyrinth': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening' },  // Game nights through the week
    'dc-hortonskids': { days: ['mon','tue','wed','thu','fri'], at: '15:30', end: '18:30', loose: true, checked: '2026-12-19', source: 'https://hortonskids.org/volunteer/' },  // Weekly sessions during the school year

    // den
    'den-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Morning, afternoon and some evening shifts
    'den-library': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'den-growhaus': null,  // Regular volunteer sessions
    'den-denhac': { days: ['tue'], at: '20:00', end: '22:00', checked: '2026-12-19', source: 'https://www.denhac.org/' },  // Weekly open evening - check the site
    'den-bikecolorado': null,  // Events through the riding season
    'den-rmrr': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekend mornings and weekday evenings
    'den-cmc': null,  // Trips year-round; courses seasonal
    'den-voc': { days: ['sun','sat'], seasonal: true },  // Weekends through the season
    'den-audubon': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekend and weekday mornings
    'den-center': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'den-ddfl': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'den-rise': { days: ['thu'], at: '18:00', end: '19:30', loose: true, checked: '2026-12-19', source: 'https://risecomedy.com/comedy-classes/improv-comedy-classes' },  // Drop-in class Thursdays 6pm; Improv 101 in terms (loose: the page lists drop-ins from Jan 7 only)
    'den-swallowhill': null,  // Terms start several times a year
    'den-asld': null,  // Courses and workshops year-round
    'den-denverfilm': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Screenings daily; festival is seasonal
    'den-zen': null,  // Introductions and weekly sittings
    'den-turnverein': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Dances several nights a week
    'den-parks': null,  // Drop-in weekly; classes seasonal
    'den-toollibrary': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Open hours several days a week
    'den-bbbs': null,  // Rolling; expect a few weeks to be matched
    'den-spanish': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Several meetups a week, mornings and evenings
    'den-frontrunners': { days: ['sat'], at: '09:15', checked: '2026-12-19', source: 'https://www.meetup.com/meetup-group-cofrontrunners/' },  // Saturday mornings, weekly
    'den-boardgames': { days: ['sat'], at: '10:00', loose: true, checked: '2026-12-19', source: 'https://www.meetup.com/the-denver-boardgames-meetup-group/' },  // Saturdays from 10am, plus other days
    'den-tattered': { days: ['tue'], at: '17:30', every: 'month', nth: 3, checked: '2026-12-19', source: 'https://www.tatteredcover.com/pages/tattered-cover-book-clubs' },  // Third Tuesday of the month, 5:30pm
    'den-volo': null,  // Seasonal leagues; new winter leagues start in January

    // la
    'la-fridaygaming': { days: ['fri'], part: 'afternoon' },  // Every Friday, 2pm to 10pm
    'la-laworks': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Projects most days, including weekends
    'la-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'afternoon', loose: true },  // Morning and afternoon shifts most days
    'la-lapl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'la-crashspace': { days: ['tue'] },  // Weekly open evening - check the site
    'la-lgbtcenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'la-spcala': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'la-treepeople': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings through the season
    'la-healthebay': null,  // Monthly cleanups plus bigger seasonal ones
    'la-labike': null,  // Rides and classes through the year
    'la-ciclavia': null,  // Several events a year, on Sundays
    'la-groundlings': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true, seasonal: true },  // Shows most nights; classes in terms
    'la-insightla': { days: ['sun'], at: '10:00', end: '11:30', checked: '2026-12-19', source: 'https://insightla.org/event/in-person-sunday-morning-group-trudy-friends/2026-12-20-10-00/' },  // Sittings weekly; courses through the year
    'la-cinematheque': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights
    'la-frontrunners': null,  // Several runs a week; check the schedule
    'la-silverlake': null,  // Terms start a few times a year
    'la-lindygroove': { days: ['thu'], at: '20:10', checked: '2026-12-19', source: 'https://lindygroove.la/' },  // Weekly dance night - check the site
    'la-laout': null,  // Seasonal leagues; pickup year-round
    'la-bicyclekitchen': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Open shop several days a week
    'la-myco': null,  // Forays after winter rain; meetings through the year
    'la-velaslavasay': { days: ['sun','sat'] },  // Weekend open hours plus events
    'la-clockshop': { days: ['sun','sat'], loose: true },  // Events through the year, mostly weekends
    'la-gardencouncil': null,  // Workdays vary by garden

    // msp
    'msp-titr': { days: ['fri','sat','sun'], loose: true },  // Train once, then usher Friday or Saturday evenings or Sunday afternoons
    'msp-2harvest': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Day, evening and weekend shifts
    'msp-library': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'msp-tcmaker': null,  // Regular open nights - check the calendar
    'msp-ourstreets': null,  // Events and meetings monthly
    'msp-millcity': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Several evenings and weekend mornings
    'msp-parks': null,  // Drop-in weekly; classes seasonal
    'msp-fmr': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings in season
    'msp-audubon': { days: ['sun','sat'], loose: true },  // Field trips most months, mostly weekends; register for each one
    'msp-outfront': null,  // Events and programmes through the month
    'msp-humane': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'msp-macphail': null,  // Terms through the year
    'msp-clay': null,  // Classes in terms; one-off workshops too
    'msp-trylon': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights
    'msp-commonground': { days: ['wed'], at: '19:30', end: '21:00', checked: '2026-12-19', source: 'https://www.commongroundmeditation.org/getting-started' },  // Weekly sittings; courses through the year
    'msp-tapestry': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Dances several nights a week
    'msp-textile': null,  // Classes year-round
    'msp-loft': null,  // Classes in terms; readings through the year
    'msp-bbbs': null,  // Rolling; expect a few weeks
    'msp-ultimate': null,  // Seasonal leagues, plus indoor winter
    'msp-urbanroots': null,  // Volunteer days through the growing season

    // nyc
    'nyc-newyorkcares': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Projects every day, including evenings and weekends
    'nyc-openrun': { days: ['sat'], part: 'morning' },  // Saturday mornings, year-round
    'nyc-brainery': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Evenings and weekends, new classes monthly
    'nyc-greenthumb': { days: ['sun','sat'], loose: true },  // Open hours vary by garden; weekends are safest
    'nyc-resistor': null,  // Regular open evenings - check the calendar
    'nyc-prospectpark': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings, seasonal
    'nyc-transalt': null,  // Monthly, usually weekday evenings
    'nyc-housingworks': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Weekly shifts; events most evenings
    'nyc-lgbtcenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Groups daily, mostly evenings
    'nyc-bpl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily, including evenings and weekends
    'nyc-magnet': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true, seasonal: true },  // Terms start regularly; shows most nights
    'nyc-cityharvest': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekday and weekend shifts
    'nyc-5bbc': { days: ['sun','sat'], loose: true },  // Weekends, mostly mornings
    'nyc-audubon': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Weekend and weekday mornings, strongest in spring and fall migration
    'nyc-marshall': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Most evenings; see the calendar
    'nyc-betanyc': null,  // Regular evening sessions
    'nyc-repaircafe': { days: ['sun'], at: '10:00', end: '13:00', loose: true, checked: '2026-12-19', source: 'https://www.repaircafe.nyc/upcoming-events' },  // Most months on a Sunday, 10am–1pm — check the events page
    'nyc-recenters': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Open daily; class schedules posted per center
    'nyc-acc': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations run regularly; shifts daily
    'nyc-parkslopeparents': null,  // Groups form continuously
    'nyc-bronxdoc': null,  // Exhibitions and classes through the year
    'nyc-nyinsight': null,  // Sittings most weeks; courses through the year
    'nyc-bkcm': null,  // Terms start a few times a year
    'nyc-cityreliquary': { days: ['sun','sat'] },  // Weekend open hours plus events
    'nyc-brooklyngrange': null,  // Volunteer days in the growing season
    'nyc-bigreuse': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Volunteer sessions through the week
    'nyc-caveat': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Shows most nights
    'nyc-mycological': { days: ['sun','sat'], seasonal: true },  // Weekend forays through the season
    'nyc-greenwood': null,  // Tours and volunteer days year-round

    // phl
    'phl-philabundance': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekday and weekend shifts
    'phl-freelibrary': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'phl-hive76': null,  // Weekly open evening - check the site
    'phl-bicyclecoalition': null,  // Events through the riding season
    'phl-williamway': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'phl-paws': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'phl-phit': { days: ['sun','tue'], loose: true, seasonal: true },  // Improv 101 terms start through the year; next in early January
    'phl-fairmount': { days: ['sun','sat'], part: 'morning', seasonal: true },  // Weekend mornings in season
    'phl-settlement': null,  // Terms start a few times a year
    'phl-filmsociety': null,  // Festival volunteering is seasonal; screenings year-round
    'phl-treetenders': null,  // Plantings in spring and fall; courses through the year
    'phl-muralarts': null,  // Paint days and tours through the year
    'phl-backonmyfeet': null,  // Runs three mornings a week, very early
    'phl-meditation': { days: ['sun'], at: '19:00', checked: '2026-12-19', source: 'https://philadelphiameditation.org/' },  // Weekly sittings - check the schedule
    'phl-jazzattack': { days: ['thu'], at: '20:00', end: '23:00', checked: '2026-12-19', source: 'https://www.jazzattackswings.com/' },  // Every Thursday, lesson 8pm, dancing 9–11pm
    'phl-pada': null,  // Seasonal leagues; pickup year-round
    'phl-bartrams': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Open daily; volunteer sessions and free boating in season
    'phl-fleisher': null,  // Terms through the year
    'phl-bikeworks': { days: ['tue','thu'], at: '18:30', end: '21:00', checked: '2026-12-19', source: 'https://neighborhoodbikeworks.org/' },  // Weekly shop nights
    'phl-woodlands': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Open daily; volunteer days through the growing season
    'phl-awbury': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Open daily; volunteer days seasonally
    'phl-queenandrook': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Open most days and evenings

    // pdx
    'pdx-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Day and evening shifts most days
    'pdx-library': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'pdx-ctrlh': null,  // Weekly open evening - check the site
    'pdx-streettrust': null,  // Events through the year
    'pdx-frontrunners': null,  // Several runs a week
    'pdx-mazamas': null,  // Hikes year-round; courses seasonal
    'pdx-friendsoftrees': { days: ['sat'], part: 'morning', seasonal: true },  // Saturday mornings, planting season
    'pdx-audubon': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekend and weekday mornings
    'pdx-qcenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'pdx-humane': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'pdx-curious': { days: ['sun','sat'], loose: true, seasonal: true },  // Shows most weekends; classes in terms
    'pdx-ethos': null,  // Terms through the year
    'pdx-multnomaharts': null,  // Seasonal terms
    'pdx-hollywood': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights
    'pdx-dharmarain': { days: ['wed'], at: '19:00', end: '21:00', loose: true, checked: '2026-12-19', source: 'https://dharma-rain.org/schedule/services/' },  // Introductions and weekly sittings
    'pdx-countrydance': null,  // Regular dance nights - check the calendar
    'pdx-ultimate': null,  // Seasonal leagues; pickup year-round
    'pdx-guardian': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening' },  // Game nights through the week
    'pdx-friendsofchildren': null,  // Rolling
    'pdx-growinggardens': null,  // Build days in spring and autumn
    'pdx-scrap': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Shop open most days; workshops monthly
    'pdx-literaryarts': null,  // Classes in terms; events year-round

    // sd
    'sd-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'afternoon', loose: true },  // Morning and afternoon shifts most days
    'sd-library': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily
    'sd-idealab': { days: ['mon','tue','wed','thu','fri','sat'], part: 'afternoon', checked: '2026-12-19', source: 'https://www.sandiego.gov/public-library/central-library/idea-lab' },  // Weekday afternoons and Saturday midday; walk-ins Friday and Saturday
    'sd-center': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'sd-humane': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'sd-improv': { days: ['sun','sat'], loose: true, seasonal: true },  // Shows most weekends; classes in terms
    'sd-cleansd': { days: ['sun','sat'], loose: true },  // Cleanups most weekends
    'sd-audubon': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Weekend and weekday mornings; sign-up opens about a month ahead
    'sd-bike': null,  // Rides and classes through the year
    'sd-dharmabums': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Sessions and classes through the week
    'sd-athenaeum': null,  // Concerts, lectures and classes through the year
    'sd-mediaarts': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true, seasonal: true },  // Screenings most nights; festival is seasonal
    'sd-canyonlands': { days: ['sun','sat'], part: 'morning' },  // Weekend mornings through the year
    'sd-trackclub': { days: ['tue','thu'], at: '18:00', checked: '2026-12-19', source: 'https://sandiegotrackclub.org/' },  // Tuesdays and Thursdays, 6pm
    'sd-parksrec': null,  // Drop-in sessions weekly; classes run seasonally
    'sd-bikesdelpueblo': null,  // Open shop hours - check the site
    'sd-myco': null,  // Forays after rain; meetings through the year
    'sd-olivewood': null,  // Volunteer days most months
    'sd-coastalroots': { days: ['sun'], at: '13:30', end: '15:30', checked: '2026-12-19', source: 'https://coastalrootsfarm.org/volunteer/' },  // Volunteer days weekly; festivals seasonally
    'sd-obpeoples': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Open daily
    'sd-chessclub': { days: ['thu','fri'], at: '13:00', end: '17:00', checked: '2026-12-19', source: 'https://sandiegochessclub.org/' },  // Club nights weekly; see the calendar
    'sd-realitychangers': null,  // Weekly programme evenings during term

    // sea
    'sea-mountaineers': null,  // Activities year-round; courses run seasonally
    'sea-wta': { days: ['sun','mon','tue','wed','thu','fri','sat'], seasonal: true },  // Weekends and weekdays through the season
    'sea-frontrunners': { days: ['sat'], at: '09:15', checked: '2026-12-19', source: 'https://seattlefrontrunners.org/saturday-morning' },  // Weekly group runs; check the site for times
    'sea-cascade': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true, seasonal: true },  // Rides most days; more in summer
    'sea-earthcorps': { days: ['sun','sat'], part: 'morning' },  // Weekend mornings, year-round
    'sea-scn': { days: ['fri'], every: 'month', nth: 3, at: '18:30', checked: '2026-12-19', source: 'https://www.meetup.com/seattle-community-network/' },  // Third Friday of the month, 6:30pm
    'sea-foodlifeline': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Day and evening shifts, most days
    'sea-birdsconnect': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Weekend and weekday mornings
    'sea-gaycity': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Open weekdays; events through the week
    'sea-spl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily, including evenings and weekends
    'sea-jetcity': { days: ['sun','sat'], loose: true, seasonal: true },  // Shows most weekends; classes in terms
    'sea-parks': null,  // Drop-in sessions weekly; classes seasonal
    'sea-humane': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Orientations regularly; shifts most days
    'sea-peps': null,  // Groups form continuously
    'sea-nwff': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Screenings most nights; workshops through the year
    'sea-insight': { days: ['mon'], at: '19:00', end: '21:00', checked: '2026-12-19', source: 'https://seattleinsight.org/event/monday-night-weekly-meditation-dharma-2-2-3-2-2-4/2026-12-21/' },  // Weekly sittings; courses through the year
    'sea-raincity': null,  // Adult camps run periodically; volunteering year-round
    'sea-cwb': { days: ['sun'] },  // Public sails on Sundays; volunteer days through the week
    'sea-beaconfoodforest': null,  // Regular work parties - check the site
    'sea-psms': null,  // Meetings monthly; forays in the wet season
    'sea-recreative': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Shop open most days; workshops through the month
    'sea-fremontabbey': null,  // Events most weeks
    'sea-chessclub': { days: ['wed'], at: '19:00', end: '23:00', checked: '2026-12-19', source: 'https://seattlechess.club/' },  // Weekly club nights; see the calendar
    'sea-pageahead': null,  // Shifts during school terms

    // sf
    'sf-np': { days: ['wed'], at: '06:29', checked: '2026-12-19', source: 'https://november-project.com/san-francisco-ca/' },  // Wednesday mornings (check the site for this week's location)
    'sf-foodbank': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Shifts most days, including evenings and weekends
    'sf-noisebridge': { days: ['tue'], at: '19:00', checked: '2026-12-19', source: 'https://www.noisebridge.net/wiki/Events' },  // Tuesday evening general meeting + classes through the week
    'sf-bike': null,  // Classes and rides most weeks
    'sf-fuf': { days: ['sat'], part: 'morning' },  // Saturday mornings, usually done by early afternoon
    'sf-826': { days: ['mon','tue','wed','thu','fri'], part: 'afternoon', loose: true },  // Orientations run regularly; after-school shifts are weekday afternoons
    'sf-ggba': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Weekend mornings and some weekdays
    'sf-zen': { days: ['sat'], part: 'morning', loose: true },  // Saturday mornings (check the calendar first)
    'sf-chess': { days: ['mon','tue','wed','thu','fri'], part: 'evening', loose: true },  // Weekday evenings; see the club calendar
    'sf-cfsf': { days: ['wed'], at: '18:30', loose: true, checked: '2026-12-19', source: 'https://www.meetup.com/sfcivictech/' },  // Wednesdays 6:30pm, online
    'sf-lgbtcenter': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Programs most days
    'sf-bats': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Evenings and weekends
    'sf-cmc': null,  // Terms start a few times a year
    'sf-disc': null,  // Seasonal leagues; pickup games year-round
    'sf-sfpl': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Daily, including evenings and weekends
    'sf-parkrun': null,  // Saturday mornings, every week
    'sf-urbanadamah': null,  // Regular volunteer days plus seasonal festivals
    'sf-crucible': { days: ['sun','mon','tue','wed','thu','fri','sat'] },  // Evenings and weekends
    'sf-muttville': null,  // Cuddle Club runs regularly; check the calendar
    'sf-ggmg': null,  // Groups and events year-round
    'sf-sffilm': null,  // Festival volunteering is seasonal; screenings year-round
    'sf-dancemission': { days: ['sun','mon','tue','wed','thu','fri','sat'], loose: true },  // Classes most days, mornings through evenings
    'sf-alemany': null,  // Regular volunteer days - check the site for this week
    'sf-bikekitchen': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening', loose: true },  // Open shop hours several evenings a week
    'sf-mssf': null,  // Forays in the wet season; meetings monthly
    'sf-prelinger': null,  // Limited open hours - check the site before going
    'sf-oddsalon': null,  // Monthly-ish evening events
    'sf-harveymilkphoto': null,  // Classes run in terms; open darkroom hours for members
    'sf-rubysclay': null,  // Classes in terms; one-off workshops too
    'sf-nerdnite': { days: ['sun','mon','tue','wed','thu','fri','sat'], part: 'evening' },  // Monthly, evenings
    'sf-dolphinclub': null,  // Open to the public on alternating days - check the site
    'sf-ggmrc': null,  // Saturday open hours at the Randall Museum
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
