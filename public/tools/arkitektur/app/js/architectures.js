// How our own projects are built, for the drawings on their pages.
//   parts: [id, kind, name, short line, column, row, what it does, boundary, how many]
//   lines: [from, to, what goes along it, 'later' when the sender doesn't wait]
//   tour:  [title, text, parts that stand out, lines with moving dots ("<" in front: what comes back), Otto's mood]
export const ARCHITECTURES = {
  'inspector-bill': {
    name: 'Inspector Bill', title: 'How Inspector Bill answers', intro: 'A duck who helps people find things on this website, on a budget nobody can break. Follow one message through, or click a part to read about it.',
    groups: [['browser', 'Your browser'], ['cf', 'Cloudflare']],
    parts: [
      ['you', 'client', 'You', 'looking for something', 0, 1, 'You click the duck and ask where to find something. Or, if you like, about a bug in your code.'],
      ['page', 'webapp', 'The page', 'where Bill walks', 1, 1, 'Draws the duck, sends your message and shows the reply. The physics, the outfits and commands such as /bread run here and send nothing.', 'browser'],
      ['tab', 'storage', 'Browser storage', 'on your device', 2, 2, 'Keeps the conversation until you close the tab, and Bill’s memory of how you treated him.', 'browser'],
      ['map', 'storage', 'Sitemap', 'pages that exist', 2, 0, 'The list of pages on the site. Links that Bill makes up are not on it.'],
      ['worker', 'gateway', 'The relay', 'Cloudflare Worker', 3.2, 1, 'The only one that knows the API key. It answers requests from srath.dk and nobody else, and at most 40 messages an hour from one address.', 'cf'],
      ['cap', 'nosql', 'Spending cap', 'Durable Object', 4.2, 0, 'Keeps one total for the day and one for the month: $1 and $10.', 'cf', 2],
      ['claude', 'external', 'Claude Haiku', 'by Anthropic', 5.3, 1.3, 'Writes the reply. The smallest and cheapest Claude model, which is plenty for a duck.'],
    ],
    lines: [['you', 'page', 'Your message.'], ['page', 'tab', 'The conversation so far.', 'later'], ['page', 'map', 'Does this page exist?'], ['page', 'worker', 'Your message, the conversation and which page you are on.'], ['worker', 'cap', 'May this message cost this much?'], ['worker', 'claude', 'The message, with a short guide to the site.']],
    tour: [
      ['You ask Bill where to find something', 'The page adds your message to the conversation, which stays in this browser tab.', ['you', 'page', 'tab'], ['you>page', 'page>tab'], 'calm'],
      ['It goes to the relay', 'The relay holds the API key, so the key never reaches a browser. Requests from other sites are turned away.', ['page', 'worker'], ['page>worker'], 'good'],
      ['First, the money', 'Before anything is spent, the relay reserves the most this reply could cost. If that would break the day’s or the month’s limit, the answer is no, and the message stops here.', ['worker', 'cap'], ['worker>cap', '<worker>cap'], 'busy'],
      ['Claude writes the reply', 'It comes back as JSON in a fixed shape: what he says, and how he feels about you.', ['worker', 'claude'], ['worker>claude', '<worker>claude'], 'good'],
      ['The real price replaces the guess', 'The reply cost less than the reservation, so the difference goes back in the budget.', ['worker', 'cap'], ['worker>cap'], 'calm'],
      ['One last check, and he speaks', 'The reply comes back to the page, which looks up every link in it. A page he only imagined is shown as plain text, never as a broken link.', ['worker', 'page', 'map', 'you'], ['<page>worker', 'page>map', '<page>map', '<you>page'], 'good'],
    ],
  },
  trails: {
    name: 'Trails, online', title: 'How a game is shared', intro: 'Up to six players in one game, without a game server. One player’s browser does the work. Knockout and Ricochet work the same way.',
    groups: [['cf', 'Cloudflare']],
    parts: [
      ['files', 'storage', 'srath.dk', 'the game’s files', 0, 1.2, 'Hands out the game itself. It only serves files, so something else has to pass messages between players.'],
      ['host', 'webapp', 'The host’s browser', 'runs the game', 1.3, 0, 'Runs the whole game: 120 updates a second, all collisions and all computer players.'],
      ['guests', 'webapp', 'The other players', 'up to five', 1.3, 2.4, 'Send their steering and draw what the host sends.', '', 3],
      ['relay', 'gateway', 'The relay', 'Cloudflare Worker', 2.7, 1.2, 'Finds the right room for an invite code.', 'cf'],
      ['room', 'broker', 'The game room', 'Durable Object', 3.8, 1.2, 'One for each game. Passes messages between the players and stores nothing.', 'cf'],
    ],
    lines: [['files', 'host', 'The game’s files.'], ['files', 'guests', 'The same files.'], ['host', 'relay', 'A WebSocket with the state of the game.'], ['guests', 'relay', 'A WebSocket with steering.'], ['relay', 'room', 'Everything for this game.']],
    tour: [
      ['Everyone gets the same game', 'The files come from the website. After that, the website is not involved.', ['files', 'host', 'guests'], ['files>host', 'files>guests'], 'calm'],
      ['One player opens a room', 'That player is the host, and gets a code of five characters to share. The relay opens a room for that code.', ['host', 'relay', 'room'], ['host>relay', 'relay>room', '<relay>room', '<host>relay'], 'good'],
      ['The others send only their steering', 'Left, right or straight, and only when it changes. The room hands it to the host.', ['guests', 'relay', 'room', 'host'], ['guests>relay', 'relay>room', '<relay>room', '<host>relay'], 'good'],
      ['The host sends the game back', 'Positions, new lines and events, 25 times a second. The others draw it, and smooth the movement in between.', ['host', 'relay', 'room', 'guests'], ['host>relay', 'relay>room', '<relay>room', '<guests>relay'], 'good'],
      ['Then it is gone', 'If the host leaves, the game ends. When the last player leaves, the room disappears. No names, chat or games are kept.', ['relay', 'room'], [], 'calm'],
    ],
  },
  regnorm: {
    name: 'Regnorm', title: 'How the worm knows the weather', intro: 'Your plants live on your phone. Only the weather, and a garden you choose to share, come from outside.',
    groups: [['phone', 'Your phone'], ['cf', 'Cloudflare']],
    parts: [
      ['alarm', 'cron', 'Morning reminder', 'once a day', 0, 0.2, 'Wakes the app for a moment, so the reminder has fresh weather even when you have not opened it.', 'phone'],
      ['app', 'webapp', 'Regnorm', 'the app', 1, 1.2, 'Works out what your plants need today from their care needs and the weather.', 'phone'],
      ['disk', 'storage', 'On the phone', 'plants and photos', 0, 2.2, 'Your plants, photos and settings. No account is needed.', 'phone'],
      ['server', 'gateway', 'Weather server', 'Cloudflare Worker', 2.6, 0.4, 'Finds the area your garden is in. It keeps nothing about who asks.', 'cf'],
      ['area', 'nosql', 'One area’s weather', 'about 10 km', 3.7, 0.4, 'One Durable Object for each area, so many gardens can share one answer. Deleted when nobody has asked for three days.', 'cf'],
      ['dmi', 'external', 'DMI', 'in Denmark', 5, -0.5, 'The Danish Meteorological Institute: measured days and forecasts.'],
      ['met', 'external', 'MET Norway', 'everywhere else', 5, 1.1, 'The Norwegian Meteorological Institute’s forecast.'],
      ['share', 'sql', 'Shared garden', 'Firestore, optional', 2.6, 2.5, 'Off until you share your garden or join one. Kept in Google’s data centres in the EU, and only members can read it.'],
      ['family', 'client', 'Those you share with', 'their phones', 3.9, 2.5, 'See the same plants, and who watered them.'],
    ],
    lines: [['alarm', 'app', 'Time for the morning reminder.'], ['app', 'disk', 'Plants, photos and settings.'], ['app', 'server', 'A rounded position.'], ['server', 'area', 'The weather for this area.'], ['area', 'dmi', 'At most every three hours.'], ['area', 'met', 'At most every three hours.'], ['app', 'share', 'Plants and watering, if you share.', 'later'], ['family', 'share', 'The same garden.']],
    tour: [
      ['It starts on your phone', 'The app reads your plants from the phone. In the morning it wakes by itself.', ['alarm', 'app', 'disk'], ['alarm>app', 'app>disk', '<app>disk'], 'calm'],
      ['It asks for the weather', 'It sends the position of your garden, rounded, so the server knows the area but not the address.', ['app', 'server'], ['app>server'], 'good'],
      ['The area remembers', 'If someone nearby has asked in the last three hours, the answer is already there, and it goes straight back to your phone.', ['app', 'server', 'area'], ['server>area', '<server>area', '<app>server'], 'good'],
      ['Otherwise it asks once, for everyone', 'DMI in Denmark, MET Norway elsewhere. However many gardens are in the area, they get one question.', ['area', 'dmi', 'met'], ['area>dmi', 'area>met', '<area>dmi', '<area>met'], 'busy'],
      ['If the source is down', 'The last answer is used for up to a day. Old weather is better than none.', ['app', 'server', 'area'], ['<server>area', '<app>server'], 'busy'],
      ['Sharing is up to you', 'Share the garden, and the others see the same plants. The phones sign in without a name, an email or a password.', ['app', 'share', 'family'], ['app>share', '<app>share', 'family>share', '<family>share'], 'good'],
    ],
  },
  'trader-dashboard': {
    draft: true,   // not on its page yet: check it against the code, then remove this line
    name: 'Trader Dashboard', title: 'How a trade is planned', intro: 'A chain of small programs on your own PC. Each reads the file the one before it wrote, and the last one can only say no.',
    groups: [['pc', 'Your PC']],
    parts: [
      ['you', 'client', 'You', 'say yes or no', 0, 2.2, 'The programs propose. You decide.'],
      ['dash', 'webapp', 'The dashboard', 'JavaScript', 1, 2.2, 'Shows charts, plans and results in the browser.', 'pc'],
      ['server', 'service', 'Local server', 'Python', 2, 2.2, 'Listens only on this PC and uses nothing but Python’s standard library.', 'pc'],
      ['scan', 'worker', 'Scanner', 'writes a watchlist', 2, 0.6, 'Looks for stocks worth a closer look.', 'pc'],
      ['entry', 'worker', 'Entry', 'writes the entry', 3, 0.6, 'Finds the price to get in at.', 'pc'],
      ['exit', 'worker', 'Exit planner', 'writes stop and target', 4, 0.6, 'Decides where to get out, both when it goes well and when it does not.', 'pc'],
      ['size', 'worker', 'Sizing', 'writes the order', 5, 0.6, 'Works out how many shares the plan allows.', 'pc'],
      ['risk', 'gateway', 'Risk check', 'can only say no', 5, 2.2, 'Stops a trade with no stop, too large a loss, too little reward, or a day that has used its limit. Closing a position is never stopped.', 'pc'],
      ['data', 'external', 'Prices and news', 'Yahoo, SEC, Alpaca', 2, -1.2, 'Prices, headlines and company filings.'],
      ['broker', 'external', 'Alpaca', 'paper trading', 6.4, 2.2, 'A practice account with pretend money. Trading with real money is not available yet.'],
    ],
    lines: [['you', 'dash', 'Clicks, and a yes or a no.'], ['dash', 'server', 'What to show and what to run.'], ['server', 'scan', 'Start the first step.'], ['scan', 'data', 'Prices, headlines and filings.'], ['scan', 'entry', 'A watchlist, as a file.'], ['entry', 'exit', 'The entry, as a file.'], ['exit', 'size', 'Stop and target, as a file.'], ['size', 'risk', 'The order, as a file.'], ['risk', 'broker', 'An order that passed every check.']],
    tour: [
      ['Everything runs on your PC', 'The dashboard talks to a small server that nobody outside the PC can reach.', ['you', 'dash', 'server'], ['you>dash', 'dash>server', '<dash>server', '<you>dash'], 'calm'],
      ['The scanner makes a list', 'It reads prices, headlines and filings, and writes a watchlist.', ['server', 'scan', 'data'], ['server>scan', 'scan>data', '<scan>data'], 'good'],
      ['One step at a time', 'Entry, exit and size each add their own file. A step can be run again or swapped without touching the others.', ['scan', 'entry', 'exit', 'size'], ['scan>entry', 'entry>exit', 'exit>size'], 'good'],
      ['The last one says no', 'No stop, too much to lose, too little to gain, or a bad day already: the trade ends here, and it tells you why.', ['size', 'risk'], ['size>risk'], 'bad'],
      ['Only then the broker', 'For now that is a paper account, so the money is pretend.', ['risk', 'broker'], ['risk>broker', '<risk>broker'], 'good'],
    ],
  },
};

// Knockout and Ricochet share their games in the same way, with other things to send.
const online = (name, others, steering, state) => { const t = ARCHITECTURES.trails; return { ...t, name: `${name}, online`, intro: `Up to six players in one game, without a game server. One player’s browser does the work. ${others} work the same way.`,
  tour: t.tour.map((step, i) => (i === 2 ? [steering[0], steering[1], ...step.slice(2)] : i === 3 ? [step[0], state, ...step.slice(2)] : step)) }; };
ARCHITECTURES.knockout = online('Knockout', 'Trails and Ricochet', ['The others send only their moves', 'Steering and dashes. The room hands them to the host.'], 'Where everyone is, 25 times a second. The others draw it.');
ARCHITECTURES.ricochet = online('Ricochet', 'Trails and Knockout', ['The others send only their controls', 'The room hands them to the host.'], 'The maze at the start of a round, and then the state of the game 25 times a second. The others draw it.');
