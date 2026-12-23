// Screen text — English only.
// 2026-10-16: the Korean/Mongolian pair was dropped on the owner's request. One language,
// so the two can no longer disagree with each other. Member-written text (notices, posts,
// events) is machine-translated into English and shown next to the original — lib/translate.js.
// The club rules stay in Korean and Mongolian (that document is written in both);
// the rules screen has its own language picker.
export const DICT = {
  en: {
    memberOnly: 'Members only',
    phone: 'Phone number', pin: 'PIN (4 digits)', login: 'Log in', logout: 'Log out',
    loginFail: 'Phone number or PIN is wrong', loginLocked: 'Too many tries — wait {s} seconds',
    loginDormant: 'This membership has ended. Please contact an officer.',
    loggingIn: 'Checking…',

    tabHome: 'Home', tabSchedule: 'Schedule', tabDues: 'Dues', tabNotices: 'Notices', tabMembers: 'Members',
    tabBoard: 'Board', tabChat: 'Free Chat',

    changePin: 'Change PIN', settings: 'Settings', cancel: 'Cancel', save: 'Save',
    add: 'Add', edit: 'Edit', del: 'Delete', close: 'Close', confirmDelete: 'Delete this?',
    saved: 'Saved', deleted: 'Deleted', failed: 'Something went wrong', required: 'Required',
    admin: 'Officer', member: 'Member', adminOnly: 'Officers only',

    upcoming: 'Coming up', noUpcoming: 'Nothing coming up',
    pinnedNotice: 'Pinned notice', myDues: 'My dues', quickUnpaid: 'Unpaid this month',
    greetMorning: 'Hello', today: 'Today',

    schedule: 'Schedule', newEvent: 'New schedule', editEvent: 'Edit schedule',
    kindRegular: 'Club Night', kindEvent: 'Event', kindTournament: 'Tournament', kindCourt: 'Court booking',
    title: 'Title', kind: 'Type', date: 'Date', startTime: 'Start', endTime: 'End',
    courts: 'Courts', location: 'Location', locationHint: 'Optional — shown instead of courts', memo: 'Note', upcomingTab: 'Upcoming', pastTab: 'Past',
    courtsN: '{n} courts', noEvents: 'No events', endBeforeStart: 'End time is before the start time',
    yes: 'Going', no: 'Not going', maybe: 'Maybe',
    attendCount: '{n} going', roster: 'Who is coming', noAnswerYet: 'No answers yet', myAnswer: 'My answer',

    rsvpUntil: 'You can change until {date}', rsvpClosed: 'Changes closed. Please ask an officer.',
    rsvpLast: 'Changes are closed. You can answer once, but not change it.',
    rsvpLateConfirm: 'You cannot cancel after this. No-show fine: 10,000₮. Going?',
    noShow: 'No-show', noShowOn: 'No-show ✓', noShowPaid: 'Fine paid', noShowConfirm: '{name}: mark as no-show and add a 10,000₮ fine?', noShowUndo: '{name}: cancel the no-show and the fine?',
    noShowFines: 'No-show fines', noShowFirst: 'Cancel the no-show first', finePaidAlready: 'This fine is already paid. Mark it as unpaid in Dues first.', notStarted: 'The event has not started yet',

    dues: 'Dues', monthlyFee: 'Monthly dues', joiningFee: 'Joining fee',
    paid: 'Paid', unpaid: 'Unpaid', paidAt: 'Paid on', method: 'How',
    cash: 'Cash', transfer: 'Bank transfer', qpay: 'QPay',
    duesGrid: 'Member payments', unpaidList: 'Not paid yet', allPaid: 'Everyone has paid 🎉',
    collected: 'Collected', received: 'Received', settlement: 'Settlement', total: 'Total', settlementHint: 'By payment date: monthly dues (any month) + joining fees. Donations are listed separately below.', donations: 'Donations', addDonation: 'Add donation', editDonation: 'Edit donation', noDonations: 'No donations this month', donorMember: 'Member', donorOutside: '— Not a member (type the name below) —', donorName: 'Donor name', amount: 'Amount', income: 'Income', duesTotal: 'Dues received', expenses: 'Expenses', balance: 'Balance', addExpense: 'Add expense', editExpense: 'Edit expense', noExpenses: 'No expenses this month', expenseTitle: 'What for', expenseTitleHint: 'e.g. Team dinner, balls, court fee', expenseTitleRequired: 'Please write what it was for', spentAt: 'Spent on', remindUnpaid: 'Remind unpaid', remindConfirm: 'Send a reminder (chat message + phone alert) to everyone who has not paid?', remindSent: 'Reminder sent to {n} members', donorNameRequired: 'Choose a member or type the donor name', amountRequired: 'Please enter the amount', expected: 'Expected', members: 'Members', duesCountNote: '{total} members = {members} paying + {exempt} exempt (coach · secretary)',
    myDuesEmpty: 'No dues records yet', joiningLabel: 'Joining fee',
    bankPayTo: 'Pay dues to this account', bankJoinHead: 'Joining fee {fee} + this month’s dues ({full} if you join by the 15th, {half} from the 16th) — pay to this account', duesPayHead: 'Monthly dues — pay by the 5th of each month', bankName: 'Bank', bankAccountNo: 'Account number', bankHolder: 'Account holder',
    myPhoto: 'My photo', myProfile: 'My profile', nameRequired: 'Please enter your name', photoChoose: 'Choose photo', photoRemove: 'Remove photo', photoDone: 'Done',
    photoHint: 'Your photo is shown next to your name in the member list, board and chat.', photoBad: 'This photo could not be used',
    photoAdjust: 'Adjust photo', photoAdjustHint: 'Drag to move · pinch or slide to zoom', photoRotate: 'Rotate', photoUse: 'Use photo',
    joinPhoto: 'Photo (optional)', joinPhotoAdd: 'Add photo', joinPhotoHint: 'A face photo helps officers and members recognize you.',
    copy: 'Copy', bankCopied: 'Account number copied', bankNoteHint: 'Please write your name in the transfer note.',
    inJoiningFee: 'Joining month — included in the joining fee',
    ownerNoFee: 'Club owner — no monthly fee',
    coachNoFee: 'Coach — no monthly fee', secretaryNoFee: 'Secretary — no monthly fee',
    inJoiningFeeHint: 'includes the first month', joinMonthHint: 'joining month dues {full} (joined by the 15th) / {half} (from the 16th)',
    markPaid: 'Mark as paid', markUnpaid: 'Mark as unpaid',

    notices: 'Notices', newNotice: 'New notice', editNotice: 'Edit notice',
    body: 'Message', photo: 'Photo', pinTop: 'Pin to top', pinned: 'Pinned',
    noNotices: 'No notices', photoPick: 'Choose photo',
    photoTooBig: 'Photo is too large', readOnly: 'Only officers can post here',

    memberList: 'Member list', newMember: 'Add member', editMember: 'Edit member',
    name: 'Name', level: 'Level', joinedAt: 'Joined', status: 'Status', role: 'Role',
    lvNewbie: 'New', lvBeginner: 'Beginner', lvIntermediate: 'Intermediate', lvAdvanced: 'Advanced',
    coach: 'Coach', filterAll: 'All', filterCoaches: 'Coaches', noCoaches: 'No coaches yet', allLevels: 'All levels', searchName: 'Search by name', noMatch: 'No members match', coachYes: 'Yes — coach', coachNo: 'No', myLevel: 'My level',
    joinAs: 'Join as', joinAsMember: 'Member', joinAsCoach: 'Coach',
    birthMonth: 'Birthday — month', birthDay: 'Birthday — day',
    birthdayHint: 'Only the month and day are saved. On your birthday the club sees it on the home ticker.',
    birthdayBoth: 'Pick both the month and the day (or leave both empty)',
    tickerBirthday: 'Happy birthday, {name}! 🎂', tickerToday: '{title} — today!', tickerDday: '{title} D-{n}',
    tickerEdit: 'Ticker message', tickerHint: 'One message per line. Birthdays and events in the next 30 days are added automatically.',
    myLevelHint: 'Pick the level that fits you. Coaches are set by the club owner.',
    stActive: 'Active', stDormant: 'Left',
    membersN: '{n} members', activeN: '{n} active', phoneTaken: 'That phone number is already registered',
    badPhone: 'Phone number must be 8 digits', pin4: 'PIN must be 4 digits',
    resetPin: 'Reset PIN', newPin: 'New PIN', firstPin: 'First PIN: {pin}',
    lastAdmin: 'The last officer cannot be changed',
    currentPin: 'Current PIN', pinChanged: 'PIN changed', badCurrentPin: 'Current PIN is wrong',
    clubName: 'Club name', titleRole: 'Position',

    roleOwner: 'Owner',
    adminGive: 'Officer (give rights)',
    duesManager: 'Dues manager', duesManagerYes: 'Yes — can mark dues',
    ownerOnly: 'Only the club owner can do this',
    cannotDeleteOwner: 'The club owner cannot be deleted',
    ownerNote: 'Giving or taking rights (officer, dues manager), editing the rules, the org chart, dues amounts and deleting members — owner only.',
    adminNote: 'Officer rights: approve members, post events and notices, mark dues.',

    rulesTitle: 'Club rules',
    rulesVersion: 'version {v}',
    rulesSee: 'Read the rules',
    rulesAgreeCheck: 'I have read and agree to the club rules',
    rulesAgreeBtn: 'I agree',
    rulesAgreed: 'Thank you',
    rulesEdit: 'Edit rules',
    rulesEditHint: 'Saving raises the version number and asks every member to agree again — unless "Small fix" is ticked.',
    rulesMinor: 'Small fix (typo, spacing) — do not ask members to agree again',
    rulesEditOther: 'Edit the {l} version instead',
    rulesSaved: 'Saved (version {v})',
    rulesOnlyKo: 'this language is not ready yet',
    rulesLangKo: '한국어',
    rulesLangMn: 'Монгол',

    orgTitle: 'Officers',
    orgHonorary: 'Honorary',
    orgAssign: '+ assign',
    orgPickMember: 'Pick from members',
    orgNotMember: '— not set —',
    orgNameOnly: 'Not a member? Type a name',
    orgNameOnlyHint: 'e.g. honorary chairman',
    orgHint: 'If you pick a member, the chart follows their name when it changes.',
    role_owner: 'Club Owner · Head Coach',
    role_president: 'Chairman',
    role_vice1: 'Vice Chairman 1',
    role_vice2: 'Vice Chairman 2',
    role_manager1: 'Secretary',
    role_match: 'Match Director',
    role_event: 'Event Director',
    role_external: 'Partnerships Director',
    role_match_asst: 'Match Assistant',
    role_event_asst: 'Event Assistant',
    role_external_asst: 'Partnerships Assistant',
    galleryTitle: 'Photos', galleryAdd: 'Add photos & videos', galleryEmpty: 'No photos yet — add the first one',
    galleryPick: 'Choose photos or videos', galleryPickHint: 'Up to {n} at a time. Videos: up to 1 minute and 50MB each.',
    videoTooLong: 'That video is longer than 1 minute — please trim it and try again',
    videoTooBig: 'That video is over 50MB — please trim it and try again',
    videoBad: 'This phone could not open that video', video: 'Video', videoUploading: 'Uploading video… {p}%', galleryNone: 'Choose at least one photo',
    gallerySave: 'Save', gallerySaved: 'Saved to your downloads',
    galleryUpload: 'Upload', galleryCaption: 'Caption', galleryCaptionHint: 'e.g. November tournament (optional)',
    calendarTab: 'Calendar', calToday: 'Today', calAddEvent: 'Add schedule', calNothing: 'Nothing on this day',
    role_honorary: 'Honorary Chairman',
    role_advisor1: 'Advisor 1',
    role_advisor2: 'Advisor 2',
    role_advisor3: 'Advisor 3',

    pushTitle: 'Phone notifications',
    pushWhat: 'New notices, new posts and comments, new events and dues reminders come to your phone.',
    pushTurnOn: 'Turn on notifications',
    pushOn: 'Notifications are on',
    pushOff: 'Turn off',
    pushOffDone: 'Turned off',
    pushTest: 'Send a test',
    pushSent: 'Sent',
    pushDenied: 'Please allow notifications in your phone settings',
    pushNo: 'This browser does not support notifications',
    pushNeedHome: 'On iPhone you must add the app to the home screen first',
    pushHowIos: 'Safari → Share button → Add to Home Screen → open it from the icon',
    pushOtherDevice: 'On for {n} other device(s)',
    pushNoDevice: 'No device is turned on',

    seeAll: 'See all',
    installApp: 'Install app',
    installTitle: 'Install the app',
    installDone: 'App installed — open it from your home screen',
    installIos: 'Open this page in Safari → tap the Share button (square with arrow) → Add to Home Screen → Add',
    installAndroid: 'Open this page in Chrome → tap ⋮ (top right) → Install app (or Add to home screen)',
    installAndroidStuck: 'If the menu says "Open app" instead, close Chrome completely, open it again and try once more',
    installSamsung: 'Tap ≡ (bottom right) → Add page to → Home screen',
    installInApp: 'This page is open inside another app (KakaoTalk, Facebook…). Copy the link below and open it in your phone browser first',
    installDesktop: 'Click the install icon at the right end of the address bar, or open the browser menu → Install',
    installLink: 'Link to the app',
    installCopy: 'Copy link',
    installCopied: 'Link copied',
    inviteLink: 'Invite link',
    inviteTitle: 'Invite a friend',
    inviteHint: 'Send this link to a friend. It opens the membership application — an officer approves it.',
    inviteShare: 'Share…',
    inviteFriends: 'Invite friends',
    inviteQrHint: 'Scan with the phone camera to open the application',
    inviteText: 'Join {club}! Apply for membership here:',
    loading: 'Loading…',

    newPost: 'New post',
    editPost: 'Edit post',
    postWhat: 'What happened?',
    postEmpty: 'Write something or add a photo',
    noPosts: 'No posts yet',
    comments: 'Comments',
    noComments: 'No comments',
    commentWrite: 'Write a comment…',
    send: 'Send',
    chat: 'Chat', chats: 'Free Chat', clubChat: 'Club chat', clubChatSub: 'Everyone in the club',
    newChat: 'New chat', chatPick: 'Chat with', chatOpen: 'Open chat', chatNoMembers: 'No other members yet',
    chatPlaceholder: 'Message…', chatMaxPhotos: 'Up to {n} photos at a time', photosN: '{n} photos', seenBy: 'Seen by', chatEmpty: 'No messages yet. Say hi! 👋', chatEarlier: 'Earlier messages',
    read: 'Read', readN: 'Read {n}', readBy: 'Read by', readNobody: 'No one has read this yet',
    chatHint: 'Tap 💬 next to a name in Members, or + New chat, to talk one-on-one.',
    chatGone: 'This chat is no longer available', formerMember: 'Former member', you: 'You', message: 'Message',
    more: 'More',
    // home feed
    feedNew: 'Post something', feedAwards: 'Awards', feedEmpty: 'Nothing here yet — be the first to post!',
    // home popups
    popupsMenu: '📢 Popups', popupsTitle: 'Popups', popupNew: 'New popup', popupEdit: 'Edit popup',
    popupStarts: 'Show from', popupEnds: 'Show until (optional)', popupNoEnd: 'no end date',
    popupLink: 'Button opens', popupLinkNone: 'No button', popupActive: 'On — show to members',
    popupHint: 'Members see one popup a day when they open the app — if several are live, they take turns day by day. Each member can hide one for today or for good.',
    popupLive: 'Live', popupScheduled: 'Scheduled', popupEnded: 'Ended', popupOff: 'Off',
    popupPreview: 'Preview', popupEmpty: 'No popups yet', popupOpen: 'Open {tab} →',
    popupHideToday: 'Hide for today', popupNever: "Don't show again", popupNext: 'Next',
    // results — Hall of Fame
    resultsTitle: 'Hall of Fame', resultsEmpty: 'No results yet', resultAdd: 'Add result',
    resultNew: 'New result', resultEdit: 'Edit result', resultName: 'Tournament', resultNameHint: 'e.g. November monthly tournament',
    kindMonthly: 'Monthly tournament', kindExternal: 'Outside tournament', allYears: 'All years',
    resultDivision: 'Division (optional)', resultDivisionHint: "e.g. Men's doubles",
    resultWinners: 'Winners', resultAddWinner: 'Add winner', resultPlace: 'Place',
    resultWinnersHint: 'Doubles: add both players with the same place.',
    resultPickMember: '— Choose a member —', resultNotMember: 'Not a club member (type the name)',
    resultNeedWinner: 'Add at least one winner', resultPhotos: 'Photos (up to {n})',
    place1: 'Winner', place2: 'Runner-up', place3: '3rd place', place4: 'Other (semi-final etc.)',
    placeShort1: '1st', placeShort2: '2nd', placeShort3: '3rd', placeShort4: 'Other',
    resultsManager: 'Results manager', resultsManagerYes: 'Yes — can post results', trophies: 'Podium finishes',
    edited: 'edited',
    editBodyOnly: 'Only the text is edited (to change photos, delete the post and write it again)',
    photoMax: 'up to 10',
    photoFailed: "{n} photo(s) couldn't be read — try a different photo",
    agoNow: 'just now',
    agoMin: '{n} min ago',
    agoHour: '{n} h ago',
    agoDay: '{n} d ago',
    showOriginal: 'original',

    repeat: 'Repeat (several dates at once)',
    repeatAuto: '🪄 Found {days} in the title',
    repeatFrom: 'From',
    repeatTo: 'To',
    repeatPreview: '{n} events will be created',
    repeatNoDays: 'Pick the days of the week',
    repeatNone: 'No matching dates',
    repeatMonthly: 'last Wednesday of the month = Monthly tournament ({n})',
    repeatBadRange: 'Check the date range',
    bulkDone: 'Created {n} events',
    bulkDoneSkip: 'Created {n} ({s} already existed)',
    repeatTooMany: 'More than 120 at once — shorten the range',

    joinRequest: 'Apply for membership',
    joinHint: 'After you apply, an officer approves it and then you can log in. Choose your own PIN.',
    joinName: 'Full name', joinNameEn: 'Name in English', joinPin: 'PIN for logging in (4 digits)',
    joinShirt: 'T-shirt size', joinShirtPick: 'Please choose your T-shirt size',
    joinRecommenders: 'Recommended by', joinRecommendersPh: 'Members who recommended you (up to 4)',
    joinReadToEnd: 'Scroll the rules to the end to agree',
    joinReadDone: 'You have read the rules',
    joinNeedRules: 'Please read the rules to the end and tick "I agree"',
    joinPrivacy: 'I agree to the collection and use of my personal information (name, phone number) for running the club',
    joinNeedPrivacy: 'Please agree to the use of your personal information',
    joinAgreedRules: 'Agreed to the rules', joinAgreedPrivacy: 'Agreed to personal info use',
    joinSend: 'Send application',
    joinDone: 'Application sent. Please wait for an officer to approve it.',
    joinPending: 'Applications',
    joinNone: 'No applications',
    joinApprove: 'Approve',
    joinReject: 'Reject',
    joinApproved: '{name} is now a member',
    joinClub: 'Club member', joinElite: 'Elite class',
    joinEliteHint: 'For the Hawaii Elite training class. Juniors: use a parent\'s phone. After the owner approves, log in with this phone and PIN.',
    eliteJoinFeeHead: 'Elite tuition {fee} a month — pay by the {day}th',
    joinEliteDone: 'Application sent. Please wait for the owner to approve it.',
    eliteApplications: 'Elite applications',
    joinRejected: 'Rejected',
    alreadyMember: 'That phone number is already registered',
    alreadyRequested: 'You have already applied',
    tooManyRequests: 'Too many applications. Please try again later.',

    // Elite player class — players (or parents) see Training · Fees · Notices; owner and elite coaches get the Elite tab
    tabElite: 'Elite', eliteMenu: '⭐ Elite class', tabTraining: 'Training', tabFees: 'Fees',
    elite_players: 'Players', elite_schedule: 'Schedule', elite_attendance: 'Attendance', elite_fees: 'Fees', elite_notices: 'Notices',
    elitePlayerNew: 'Add player', elitePlayerEdit: 'Edit player', elitePlayersEmpty: 'No players yet',
    elitePhone: 'Phone (parent\'s for juniors)', eliteBirthYear: 'Birth year', eliteAssignedCoach: 'Coach',
    eliteParentName: 'Parent name', eliteParentPhone: 'Parent phone', eliteMonthly: 'Monthly tuition',
    eliteFeeBlank: 'blank = {fee}',
    elitePinHint: 'Leave PIN blank to use the last 4 digits of the phone. The player (or parent) logs in with this phone and PIN.',
    eliteCoaches: 'Elite coaches', eliteCoach: 'Elite coach', eliteCoachAdd: 'Add elite coach', eliteCoachRemove: 'Remove',
    eliteCoachRemoveAsk: 'Remove this elite coach?',
    eliteCoachHint: 'Elite coaches can manage players, training, attendance, tuition and elite notices.',
    eliteSessionNew: 'Add training', eliteSessionEdit: 'Edit training', eliteSessionPick: 'Training',
    court: 'Court', noTraining: 'No training scheduled', present: 'Present', absent: 'Absent', notChecked: 'Not checked',
    eliteFeeHead: 'Elite tuition — pay by the {day}th of each month', myFees: 'My tuition',
    eliteDueHint: 'Due by the {day}th · default {fee}', eliteDefaultFee: 'Elite default tuition',

    dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: ['January', 'February', 'March', 'April', 'May', 'June',
             'July', 'August', 'September', 'October', 'November', 'December'],
  },
};

export const LANG = 'en';

export function t(key, vars) {
  let s = DICT.en[key] ?? key;
  if (Array.isArray(s)) return s;
  if (vars) for (const k in vars) s = String(s).split(`{${k}}`).join(vars[k]);
  return s;
}

// Fills every element marked with data-i18n.
export function applyStatic() {
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.documentElement.lang = 'en';
}

export const fmtMoney = (n) => Number(n || 0).toLocaleString('en-US');

// '2026-10-18' → 'Oct 18 (Sun)'
export function fmtDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const dow = t('dow')[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${t('months')[m - 1].slice(0, 3)} ${d} (${dow})`;
}
export const fmtMonth = (ym) => {
  const [y, m] = String(ym).split('-').map(Number);
  return `${t('months')[m - 1]} ${y}`;
};

// '2026-10-15 19:40:12' → '3 h ago'.
// The server writes Ulaanbaatar wall-clock time. We read "now" on the same wall clock,
// so subtracting the two is accurate no matter where the phone is set.
const UB_NOW = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const asTs = (s) => Date.parse(String(s).replace(' ', 'T') + 'Z');

export function timeAgo(stamp) {
  const then = asTs(stamp);
  if (!Number.isFinite(then)) return String(stamp || '');
  const now = asTs(UB_NOW.format(new Date()).replace('T', ' '));
  const sec = Math.max(0, Math.round((now - then) / 1000));
  if (sec < 60) return t('agoNow');
  if (sec < 3600) return t('agoMin', { n: Math.floor(sec / 60) });
  if (sec < 86400) return t('agoHour', { n: Math.floor(sec / 3600) });
  const days = Math.floor(sec / 86400);
  if (days <= 7) return t('agoDay', { n: days });
  return String(stamp).slice(0, 10);
}

export const levelLabel = (lv) => t({ newbie: 'lvNewbie', beginner: 'lvBeginner', intermediate: 'lvIntermediate', advanced: 'lvAdvanced' }[lv] || 'lvBeginner');
export const kindLabel = (k) => t({ regular: 'kindRegular', event: 'kindEvent', tournament: 'kindTournament', court: 'kindCourt' }[k] || 'kindEvent');
export const methodLabel = (m) => (m ? t(m) : '');
