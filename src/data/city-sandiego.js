/* Curated communities — San Diego. */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./core.js');

  FYC.addCity({
    id: 'sd',
    name: 'San Diego',
    region: 'CA',
    aliases: ['san diego', 'sd', 'north park', 'la jolla', 'oceanside', 'chula vista', 'encinitas', 'pacific beach'],
    orgs: [
      {
        id: 'sd-foodbank',
        name: 'San Diego Food Bank',
        neighborhood: 'Miramar warehouse + North County',
        blurb: 'Warehouse shifts sorting and packing food for the county. Simple, physical, obviously useful, and done beside a room full of other people.',
        interests: ['volunteering', 'food'],
        url: 'https://sandiegofoodbank.org/',
        firstStep: {
          kind: 'signup',
          label: 'Book a single volunteer shift',
          url: 'https://sandiegofoodbank.org/volunteer/',
          when: 'Morning and afternoon shifts most days'
        },
        expect: [
          'Brief training, then a task you cannot get wrong',
          'Two to three hours, complete in itself',
          'Free'
        ],
        solo: 5, gentleness: 5, structure: 'shift', commitment: 'one-off', cost: 0,
        when: ['weekday-day', 'weekend'], size: 'large', goals: ['impact', 'friends']
      },
      {
        id: 'sd-library',
        name: 'San Diego Public Library',
        neighborhood: '35+ branches',
        blurb: 'Free book clubs, conversation groups for English learners, writing workshops, craft nights, storytimes and talks — plus a central library worth visiting on its own.',
        interests: ['books', 'language', 'social', 'newcomer', 'writing', 'crafts', 'parents'],
        url: 'https://www.sandiego.gov/public-library',
        firstStep: {
          kind: 'rsvp',
          label: 'Find one event at your nearest branch',
          url: 'https://www.sandiego.gov/public-library',
          when: 'Daily'
        },
        expect: [
          'Free, and usually no registration',
          'Your branch is close enough that leaving early costs nothing',
          'Conversation groups are designed around strangers talking to each other',
          'Nobody asks why you came'
        ],
        solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'weekly', cost: 0,
        when: ['weekday-day', 'weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'skill', 'routine']
      },
      {
        id: 'sd-idealab',
        name: 'Central Library IDEA Lab',
        neighborhood: 'East Village',
        blurb: 'A free public makerspace on the fourth floor of the Central Library, with a laser cutter, 3D printers, a small CNC mill, vinyl cutters and sewing machines, and walk-in hours for anyone.',
        interests: ['making', 'tech', 'art', 'crafts'],
        url: 'https://www.sandiego.gov/public-library/central-library/idea-lab',
        firstStep: {
          kind: 'visit',
          label: 'Walk in during open hours, or book a makerspace appointment',
          url: 'https://www.sandiego.gov/public-library/central-library/idea-lab',
          when: 'Weekday afternoons and Saturday midday; walk-ins Friday and Saturday'
        },
        expect: [
          'Free; 3D printing costs nothing, but you bring your own materials for everything else',
          'Read the equipment guides on the page before your first visit',
          'Staff run the room, so asking how a machine works is the normal way in',
          'Appointments are one per person per day, Monday to Thursday'
        ],
        solo: 4, gentleness: 4, structure: 'drop-in', commitment: 'one-off', cost: 0,
        when: ['weekday-day', 'weekend'], size: 'small', goals: ['skill', 'friends']
      },
      {
        id: 'sd-center',
        name: 'The San Diego LGBT Community Center',
        neighborhood: 'Hillcrest',
        blurb: 'Free drop-in groups most days — social, support, youth, trans, elders — in a building whose entire purpose is that you can walk in knowing nobody.',
        interests: ['lgbtq', 'social', 'support', 'newcomer'],
        url: 'https://thecentersd.org/',
        firstStep: {
          kind: 'visit',
          label: 'Pick one free group from the calendar and go',
          url: 'https://thecentersd.org/',
          when: 'Programs most days'
        },
        expect: [
          'Most programs are free and drop-in',
          'Staff expect people who say "I don\'t know anyone here"',
          'Hillcrest means you can combine it with somewhere to go afterwards',
          'A lot of people there arrived alone'
        ],
        solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'weekly', cost: 0,
        when: ['weekday-eve', 'weekend'], size: 'large', goals: ['friends', 'routine']
      },
      {
        id: 'sd-humane',
        name: 'San Diego Humane Society',
        neighborhood: 'Campuses countywide',
        blurb: 'Large shelter network with a well-run volunteer programme — dog walking, cat socialising, fostering and adoption events, with proper training first.',
        interests: ['animals', 'volunteering'],
        url: 'https://www.sdhumane.org/',
        firstStep: {
          kind: 'signup',
          label: 'Apply and book a volunteer orientation',
          url: 'https://www.sdhumane.org/volunteer/',
          when: 'Orientations regularly; shifts most days'
        },
        expect: [
          'Application and orientation come before your first shift',
          'Recurring shifts mean the same volunteers each week',
          'Free, with a minimum commitment once trained'
        ],
        solo: 5, gentleness: 5, structure: 'register', commitment: 'weekly', cost: 0,
        when: ['weekday-day', 'weekday-eve', 'weekend'], size: 'large', goals: ['impact', 'routine', 'friends']
      },
      {
        id: 'sd-improv',
        name: 'Finest City Improv',
        neighborhood: 'Hillcrest',
        blurb: 'Improv theatre and school with cheap shows and a level-one class made up entirely of people who have never done it before.',
        interests: ['theater', 'social'],
        url: 'https://finestcityimprov.com/',
        firstStep: {
          kind: 'register',
          label: 'Watch a cheap show, then sign up for Level 1',
          url: 'https://finestcityimprov.com/',
          when: 'Shows most weekends; classes in terms'
        },
        expect: [
          'Level 1 assumes nothing and has no public performance early on',
          'You will be on first-name terms with a dozen people within two sessions',
          'Classes cost money; a show is cheap reconnaissance'
        ],
        solo: 5, gentleness: 3, structure: 'course', commitment: 'seasonal', cost: 2,
        when: ['weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'skill']
      },
      {
        id: 'sd-cleansd',
        name: 'I Love A Clean San Diego',
        neighborhood: 'Beaches, canyons & creeks countywide',
        blurb: 'Runs cleanups across the county year-round, including the enormous Coastal Cleanup Day. A couple of hours outdoors with a clear task and no small talk required.',
        interests: ['environment', 'outdoors', 'volunteering'],
        url: 'https://cleansd.org/',
        firstStep: {
          kind: 'signup',
          label: 'Join one cleanup near you',
          url: 'https://cleansd.org/',
          when: 'Cleanups most weekends'
        },
        expect: [
          'Bags, gloves and instructions are handed to you on arrival',
          'Two to three hours, finished by lunchtime',
          'Free, and you end up somewhere beautiful either way',
          'People come alone constantly'
        ],
        solo: 5, gentleness: 5, structure: 'shift', commitment: 'one-off', cost: 0,
        when: ['weekend'], size: 'large', goals: ['impact', 'friends']
      },
      {
        id: 'sd-audubon',
        name: 'San Diego Bird Alliance',
        neighborhood: 'Reserves across the county',
        blurb: 'Guided bird walks in one of the richest birding regions in the country. Slow, quiet, outdoors, and full of people delighted to explain things.',
        interests: ['nature', 'outdoors', 'environment'],
        url: 'https://www.sandiegobirdalliance.org/',
        firstStep: {
          kind: 'rsvp',
          label: 'Register for a local birding outing',
          url: 'https://www.sandiegobirdalliance.org/birding/local-birding-outings.html',
          when: 'Weekend and weekday mornings; sign-up opens about a month ahead'
        },
        expect: [
          'Bring binoculars if you have them; ask the leader if you don\'t',
          'Mostly standing still rather than hiking',
          'Everyone is welcome; register online first'
        ],
        solo: 5, gentleness: 5, structure: 'register', commitment: 'one-off', cost: 0,
        when: ['weekend', 'weekday-day'], size: 'small', goals: ['friends', 'skill']
      },
      {
        id: 'sd-bike',
        name: 'San Diego County Bicycle Coalition',
        neighborhood: 'Countywide',
        blurb: 'Advocacy plus group rides and classes, including ones aimed squarely at people who have never ridden in traffic and would rather not start alone.',
        interests: ['cycling', 'civic', 'environment', 'social'],
        url: 'https://sdbikecoalition.org/',
        firstStep: {
          kind: 'rsvp',
          label: 'Join a group ride or a confidence class',
          url: 'https://sdbikecoalition.org/',
          when: 'Rides and classes through the year'
        },
        expect: [
          'Classes exist specifically for anxious riders',
          'Rides state their pace up front, and nobody gets dropped',
          'Usually free or low-cost',
          'The weather means this works year-round here'
        ],
        solo: 4, gentleness: 4, structure: 'rsvp', commitment: 'one-off', cost: 0,
        when: ['weekend', 'weekday-eve'], size: 'medium', goals: ['skill', 'friends', 'impact']
      },
      {
        id: 'sd-dharmabums',
        name: 'The Dharma Bum Temple',
        neighborhood: 'University Heights',
        blurb: 'A deliberately beginner-focused Buddhist temple whose entire premise is introducing newcomers — free classes, free meditation and no expectation that you join anything.',
        interests: ['stillness', 'faith', 'support', 'social'],
        url: 'https://thedharmabums.org/',
        firstStep: {
          kind: 'visit',
          label: 'Go to a free beginner meditation session',
          url: 'https://thedharmabums.org/',
          when: 'Sessions and classes through the week'
        },
        expect: [
          'Being a complete beginner is the assumed starting point, not an exception',
          'Free, and you are not asked to convert to anything',
          'Instructions are spoken aloud throughout',
          'They actively point newcomers to other local groups too'
        ],
        solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'weekly', cost: 0,
        when: ['weekday-eve', 'weekend'], size: 'medium', goals: ['routine', 'friends']
      },
      {
        id: 'sd-athenaeum',
        name: 'Athenaeum Music & Arts Library',
        neighborhood: 'La Jolla',
        blurb: 'A members\' music and arts library running concerts, lectures and art classes — an unusually civilised place to turn up alone and sit among people.',
        interests: ['music', 'art', 'books', 'social'],
        url: 'https://ljathenaeum.org/',
        firstStep: {
          kind: 'rsvp',
          label: 'Go to one concert or lecture, or book an art class',
          url: 'https://ljathenaeum.org/',
          when: 'Concerts, lectures and classes through the year'
        },
        expect: [
          'Art classes put you in a small group with a shared task',
          'Tickets and classes cost money; members pay less',
          'The building itself is a reason to go'
        ],
        solo: 5, gentleness: 5, structure: 'rsvp', commitment: 'one-off', cost: 1,
        when: ['weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'skill']
      },
      {
        id: 'sd-mediaarts',
        name: 'Media Arts Center San Diego',
        neighborhood: 'Digital Gym Cinema, Downtown',
        blurb: 'Independent cinema plus filmmaking classes and youth programmes, with volunteer roles at screenings and the San Diego Latino Film Festival.',
        interests: ['filmphoto', 'art', 'volunteering', 'social'],
        url: 'https://mediaartscenter.org/',
        firstStep: {
          kind: 'rsvp',
          label: 'Go to one screening, or ask about volunteering',
          url: 'https://mediaartscenter.org/',
          when: 'Screenings most nights; festival is seasonal'
        },
        expect: [
          'Festival volunteering puts you on a team for a fortnight',
          'Tickets are cheap; volunteering is free',
          'Classes exist if you want to make things rather than watch them'
        ],
        solo: 5, gentleness: 5, structure: 'rsvp', commitment: 'one-off', cost: 1,
        when: ['weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'skill', 'impact']
      },
      {
        id: 'sd-canyonlands',
        name: 'San Diego Canyonlands',
        neighborhood: 'Canyons across the city',
        blurb: 'Restoration workdays and trail building in the canyons that run through San Diego\'s neighbourhoods — outdoors, hands busy, easy conversation.',
        interests: ['outdoors', 'environment', 'volunteering', 'gardening', 'nature'],
        url: 'https://sdcanyonlands.org/',
        firstStep: {
          kind: 'signup',
          label: 'Join one canyon workday',
          url: 'https://sdcanyonlands.org/',
          when: 'Weekend mornings through the year'
        },
        expect: [
          'Tools, gloves and instructions are provided',
          'Small crews mean you talk to the same few people all morning',
          'Free, a few hours, no follow-up expected',
          'You discover canyons ten minutes from your house that you never knew existed'
        ],
        solo: 5, gentleness: 5, structure: 'shift', commitment: 'one-off', cost: 0,
        when: ['weekend'], size: 'medium', goals: ['impact', 'friends', 'skill']
      },
      {
        id: 'sd-trackclub',
        name: 'San Diego Track Club',
        neighborhood: 'Mira Mesa, San Marcos and Mission Bay',
        blurb: 'A long-running club with weekly track and tempo workouts that guests are welcome to join. Turning up alone is the standard way people join.',
        interests: ['running', 'fitness', 'outdoors', 'social'],
        url: 'https://sandiegotrackclub.org/',
        firstStep: {
          kind: 'dropin',
          label: 'Turn up to a Tuesday track or Thursday tempo workout',
          url: 'https://sandiegotrackclub.org/',
          when: 'Tuesdays and Thursdays, 6pm'
        },
        expect: [
          'Guests welcome; regulars are asked to join the club',
          'Track on Tuesdays, a tempo run on Thursdays',
          'Tuesday track sessions move to trails in summer'
        ],
        solo: 4, gentleness: 4, structure: 'drop-in', commitment: 'weekly', cost: 0,
        when: ['weekday-eve'], size: 'medium', goals: ['routine', 'friends']
      },
      {
        id: 'sd-parksrec',
        name: 'San Diego Parks & Recreation',
        neighborhood: 'Rec centres citywide',
        blurb: 'City-run recreation centres with cheap adult classes and drop-in sports \u2014 dance, volleyball, basketball, pickleball, fitness \u2014 in nearly every neighbourhood.',
        interests: ['sports', 'dance', 'fitness', 'social', 'art'],
        url: 'https://www.sandiego.gov/parks-and-recreation',
        firstStep: {
          kind: 'register',
          label: 'Find your nearest rec centre and register for one class or drop-in session',
          url: 'https://www.sandiego.gov/parks-and-recreation',
          when: 'Drop-in sessions weekly; classes run seasonally'
        },
        expect: [
          'Drop-in sessions cost a few dollars and need no commitment',
          'Seasonal classes mean the same faces for eight to ten weeks, which is how friendships actually form',
          'Adult beginner sections exist for most activities',
          'Your nearest centre is probably closer than you think'
        ],
        solo: 4, gentleness: 4, structure: 'drop-in', commitment: 'weekly', cost: 1,
        when: ['weekday-eve', 'weekend', 'weekday-day'], size: 'medium', goals: ['routine', 'friends', 'skill']
      },
      {
        id: 'sd-bikesdelpueblo',
        name: 'Bikes del Pueblo',
        neighborhood: 'City Heights',
        blurb: 'A volunteer collective running a free DIY bike repair space where you fix your own bike with help, no money required.',
        interests: ['making', 'cycling', 'volunteering', 'social'],
        url: 'https://bikesdelpueblo.org/',
        firstStep: {
          kind: 'dropin',
          label: 'Bring your bike during open shop hours',
          url: 'https://bikesdelpueblo.org/',
          when: 'Open shop hours \u2014 check the site'
        },
        expect: [
          'Free, and donations are optional',
          'Volunteers teach rather than fix it for you',
          'Bilingual and genuinely community-run'
        ],
        solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'one-off', cost: 0,
        when: ['weekend', 'weekday-eve'], size: 'small', goals: ['skill', 'friends', 'impact']
      },
      {
        id: 'sd-myco',
        name: 'San Diego Mycological Society',
        neighborhood: 'Forays around the county',
        blurb: 'A mushroom club running forays after the winter rains, identification sessions and an annual fair \u2014 a surprisingly active scene for a semi-desert.',
        interests: ['nature', 'outdoors', 'food', 'social'],
        url: 'https://sdmyco.org/',
        firstStep: {
          kind: 'rsvp',
          label: 'Come to a meeting or a foray as a guest',
          url: 'https://sdmyco.org/',
          when: 'Forays after rain; meetings through the year'
        },
        expect: [
          'Slow walking and crouching rather than hiking',
          'Small membership; guests usually welcome first',
          'Never eat anything without an expert confirming it'
        ],
        solo: 5, gentleness: 5, structure: 'register', commitment: 'one-off', cost: 1,
        when: ['weekend'], size: 'small', goals: ['friends', 'skill']
      },
      {
        id: 'sd-olivewood',
        name: 'Olivewood Gardens',
        neighborhood: 'National City',
        blurb: 'A seven-acre organic garden and teaching kitchen in a restored Victorian house, running volunteer days and free cooking programmes for the neighbourhood.',
        interests: ['gardening', 'food', 'volunteering', 'environment', 'parents'],
        url: 'https://olivewoodgardens.org/',
        firstStep: {
          kind: 'signup',
          label: 'Sign up for a volunteer garden day',
          url: 'https://olivewoodgardens.org/',
          when: 'Volunteer days most months'
        },
        expect: [
          'No experience needed; tools and instructions provided',
          'Small groups mean you talk to the same few people',
          'Free',
          'The house and the view make it feel like a day out rather than a chore'
        ],
        solo: 5, gentleness: 5, structure: 'shift', commitment: 'one-off', cost: 0,
        when: ['weekend', 'weekday-day'], size: 'small', goals: ['impact', 'friends', 'skill']
      },
      {
        id: 'sd-coastalroots',
        name: 'Coastal Roots Farm',
        neighborhood: 'Encinitas',
        blurb: 'A Jewish community farm that gives away much of what it grows, with free volunteer days, a pay-what-you-can farm stand and seasonal festivals open to everyone.',
        interests: ['gardening', 'food', 'faith', 'volunteering', 'environment'],
        url: 'https://coastalrootsfarm.org/',
        firstStep: {
          kind: 'signup',
          label: 'Join a free volunteer day',
          url: 'https://coastalrootsfarm.org/',
          when: 'Volunteer days weekly; festivals seasonally'
        },
        expect: [
          'No experience needed and no religious participation required',
          'Free, and much of the harvest is given away',
          'Festivals are a low-pressure way to see the place first'
        ],
        solo: 5, gentleness: 5, structure: 'shift', commitment: 'one-off', cost: 0,
        when: ['weekend', 'weekday-day'], size: 'medium', goals: ['impact', 'friends', 'skill']
      },
      {
        id: 'sd-obpeoples',
        name: "Ocean Beach People's Organic Food Market",
        neighborhood: 'Ocean Beach',
        blurb: 'A member-owned co-operative grocery running since 1971, with volunteer shifts, classes and a community noticeboard that is a genuine local institution.',
        interests: ['food', 'volunteering', 'environment', 'social'],
        url: 'https://obpeoplesfood.coop/',
        firstStep: {
          kind: 'visit',
          label: 'Visit, read the noticeboard, and ask about volunteering',
          url: 'https://obpeoplesfood.coop/',
          when: 'Open daily'
        },
        expect: [
          'Member-owned, so asking how to get involved is expected',
          'The noticeboard is a genuine map of what is happening locally',
          'Free to visit; membership is modest',
          'Staff and regulars actually talk to each other, which is rarer than it should be'
        ],
        solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'one-off', cost: 0,
        when: ['weekday-day', 'weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'impact']
      },
      {
        id: 'sd-chessclub',
        name: 'San Diego Chess Club',
        neighborhood: 'Balboa Park',
        blurb: 'A long-running club with casual play nights alongside rated events, in a city where chess is also played outdoors in Balboa Park.',
        interests: ['games', 'social'],
        url: 'https://sandiegochessclub.org/',
        firstStep: {
          kind: 'visit',
          label: 'Come to a casual club night',
          url: 'https://sandiegochessclub.org/',
          when: 'Club nights weekly; see the calendar'
        },
        expect: [
          'A board means you can be quiet and still be part of things',
          'Casual nights come before the rated tournaments \u2014 start there',
          'Small drop-in fee',
          'The outdoor chess tables in Balboa Park are the free alternative'
        ],
        solo: 5, gentleness: 4, structure: 'drop-in', commitment: 'weekly', cost: 1,
        when: ['weekday-eve', 'weekend'], size: 'small', goals: ['friends', 'routine', 'skill']
      },
      {
        id: 'sd-realitychangers',
        name: 'Reality Changers',
        neighborhood: 'City Heights',
        blurb: 'Helps first-generation students become the first in their families to attend college, with volunteers acting as tutors and mentors on weekly programme nights.',
        interests: ['mentoring', 'volunteering', 'books'],
        url: 'https://realitychangers.org/',
        firstStep: {
          kind: 'signup',
          label: 'Apply to volunteer as a tutor or mentor',
          url: 'https://realitychangers.org/',
          when: 'Weekly programme evenings during term'
        },
        expect: [
          'No teaching background required; they brief volunteers',
          'You work in a room alongside other volunteers, not alone',
          'Expect an application and a background check',
          'Free, and the weekly rhythm means you see the same students'
        ],
        solo: 5, gentleness: 4, structure: 'register', commitment: 'seasonal', cost: 0,
        when: ['weekday-eve'], size: 'medium', goals: ['impact', 'skill']
      }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
