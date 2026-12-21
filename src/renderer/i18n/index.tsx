import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Lang = 'en' | 'bn';

const en = {
  appName: 'MERQO Coaching Management Suite', tagline: 'Coaching & Institute Management',
  dashboard: 'Dashboard', admission: 'Admission', people: 'People', academic: 'Academic',
  exam: 'Examinations', finance: 'Finance', library: 'Library', admin: 'Administration',
  reports: 'Reports & Analytics', settings: 'Settings', printStudio: 'Print Studio',
  attendanceGrid: 'Attendance Grid', marksEntry: 'Marks Entry', mcqRunner: 'MCQ Test Runner',
  feeCollection: 'Fee Collection & Dues', routineGrid: 'Weekly Routine',
  search: 'Search', searchAll: 'Search students, teachers, courses, invoices…',
  add: 'Add New', edit: 'Edit', delete: 'Delete', save: 'Save', cancel: 'Cancel', close: 'Close',
  view: 'View', print: 'Print', exportCsv: 'Export CSV', importCsv: 'Import CSV',
  refresh: 'Refresh', loading: 'Loading…', noData: 'No records found', all: 'All',
  actions: 'Actions', page: 'Page', of: 'of', perPage: 'per page', total: 'Total',
  confirmDelete: 'Delete this record? This cannot be undone.',
  saved: 'Saved successfully', deleted: 'Deleted', error: 'Something went wrong',
  required: 'This field is required', select: 'Select…', yes: 'Yes', no: 'No',
  from: 'From', to: 'To', today: 'Today', last7: 'Last 7 days', last30: 'Last 30 days',
  thisMonth: 'This month', custom: 'Custom', date: 'Date', status: 'Status', filter: 'Filter',
  sortAsc: 'Ascending', sortDesc: 'Descending', clear: 'Clear', apply: 'Apply',
  login: 'Sign In', logout: 'Sign Out', username: 'Username', password: 'Password',
  welcomeBack: 'Welcome back', loginSub: 'Sign in to manage your institute',
  setup: 'First-time Setup', setupSub: 'Create your institute and administrator account',
  instituteName: 'Institute Name', ownerName: 'Owner Name', adminAccount: 'Administrator Account',
  fullName: 'Full Name', seedDemo: 'Load sample demo data (SSC, HSC, Admission, IELTS, IT)',
  seedDemoHint: 'Clearly-marked sample data so you can explore every module. You can start fresh later.',
  startFresh: 'Start with an empty institute', createInstitute: 'Create Institute & Continue',
  activation: 'License Activation', activationSub: 'Enter the license key issued for this computer',
  licenseKey: 'License Key', activate: 'Activate', deviceToken: 'Device Token',
  deviceTokenHint: 'Send this token to MERQO to receive your license key for this computer.',
  uploadKeyFile: 'Upload key file (.txt)', copy: 'Copy', copied: 'Copied',
  bridgeError: 'Cannot connect to the MERQO desktop service',
  bridgeErrorSub: 'MERQO runs as an installed Windows application. Please launch the MERQO app — the interface cannot work in a plain browser and no sample data is shown instead.',
  retry: 'Retry', demoBanner: 'Demo — view only: sample institute data, changes are disabled. Explore freely; printing, exporting and search still work.',
  productOf: 'A Product Of MERQO Online', owner: 'Owner', contact: 'Contact',
  greetingMorning: 'Good morning', greetingAfternoon: 'Good afternoon', greetingEvening: 'Good evening',
  students: 'Students', activeStudents: 'Active Students', teachers: 'Teachers', batches: 'Batches',
  courses: 'Courses', newEnquiries: 'New Enquiries', attendanceToday: "Today's Attendance",
  present: 'Present', absent: 'Absent', late: 'Late', leave: 'Leave', excused: 'Excused',
  collected: 'Collected', billed: 'Billed', due: 'Due / Receivable', advance: 'Advance',
  expenses: 'Expenses', income: 'Income', net: 'Net', upcomingExams: 'Upcoming Exams',
  todaysClasses: "Today's Classes", notifications: 'Notifications', calendar: 'Calendar',
  followUps: 'Follow-ups Due', duesDue: 'Fees Due', collectionTrend: 'Collection Trend',
  attendanceTrend: 'Attendance Trend', enrolmentByCourse: 'Students by Course',
  financeSummary: 'Finance Summary', quickActions: 'Quick Actions',
  newStudent: 'New Student', newEnquiry: 'New Enquiry', collectFee: 'Collect Fee',
  markAttendance: 'Mark Attendance', newExam: 'New Exam', viewAll: 'View all',
  noNotifications: 'Nothing needs attention right now', noClasses: 'No classes scheduled',
  noEvents: 'No upcoming events', passRate: 'Pass Rate', avgScore: 'Average Score',
  markAll: 'Mark all', saveAttendance: 'Save Attendance', selectBatch: 'Select batch',
  selectExam: 'Select exam', selectStudent: 'Select student', selectTest: 'Select MCQ test',
  written: 'Written', mcq: 'MCQ', practical: 'Practical', viva: 'Viva', grace: 'Grace',
  obtained: 'Obtained', merit: 'Merit Position', grade: 'Grade', gpa: 'GPA',
  saveMarks: 'Save Marks', approve: 'Approve', approved: 'Approved',
  startTest: 'Start Test', submitTest: 'Submit Test', timeLeft: 'Time Left',
  question: 'Question', answered: 'Answered', unanswered: 'Unanswered', correct: 'Correct',
  wrong: 'Wrong', score: 'Score', rank: 'Rank', result: 'Result',
  negativeMarking: 'Negative marking applies per wrong answer',
  confirmSubmit: 'Submit the test now? Answers cannot be changed afterwards.',
  amount: 'Amount', method: 'Payment Method', account: 'Account', reference: 'Reference',
  collect: 'Collect Payment', outstanding: 'Outstanding Invoices', dueList: 'Due List',
  generateInvoices: 'Generate Monthly Invoices', period: 'Period (YYYY-MM)',
  waive: 'Waive', refund: 'Refund', studentLedger: 'Student Ledger',
  routineConflict: 'Schedule conflict detected', day: 'Day', time: 'Time', room: 'Room',
  subject: 'Subject', teacher: 'Teacher', batch: 'Batch',
  reportType: 'Report Type', runReport: 'Run Report', summary: 'Summary',
  profitLoss: 'Profit & Loss', balanceSheet: 'Balance Summary', trialBalance: 'Trial Balance',
  cashFlow: 'Cash Flow', payrollReport: 'Payroll', attendanceReport: 'Attendance',
  examReport: 'Exam / Merit', duesReport: 'Dues & Collection', admissionReport: 'Admissions',
  document: 'Document', preview: 'Preview', generate: 'Generate',
  printHint: 'Choose a document and record, generate the A4 preview, then print.',
  general: 'General', modules: 'Modules', users: 'Users & Roles', backup: 'Backup & Restore',
  lan: 'LAN / Multi-PC', about: 'About',
  language: 'Language', instituteProfile: 'Institute Profile', logo: 'Institute Logo',
  uploadLogo: 'Upload Logo', removeLogo: 'Remove Logo',
  moduleHint: 'Turn modules on or off. Hidden modules disappear from the menu for everyone.',
  role: 'Role', permissions: 'Permissions', createUser: 'Create User', createRole: 'Create Role',
  changePassword: 'Change Password', currentPassword: 'Current Password', newPassword: 'New Password',
  createBackup: 'Create Backup Now', restore: 'Restore', backups: 'Available Backups',
  backupHint: 'Backups contain the full institute database. Restore replaces current data — create a fresh backup first.',
  branchExport: 'Export Branch Data', branchImport: 'Import Branch Data',
  lanHint: 'Share one institute database across PCs on your trusted office network (port 47822).',
  startHost: 'Start as Host', stopHost: 'Stop Host', connectClient: 'Connect to Host',
  disconnect: 'Disconnect', hostAddress: 'Host Address (IP)', mode: 'Mode',
  standalone: 'Standalone', host: 'Host', client: 'Client', connected: 'Connected',
  developer: 'Developer', version: 'Version', license: 'License', licensedTo: 'Licensed to',
  expires: 'Expires', lifetime: 'Lifetime', notLicensed: 'Not activated',
  aboutText: 'MERQO Coaching Management Suite — complete offline management for coaching centres and institutes in Bangladesh: admission, batches, routine, attendance, examinations, MCQ tests, fees, payroll, library, printing and reports. Your data stays on your computer.',
  allRights: 'All rights reserved.',
  collapse: 'Collapse menu', expand: 'Expand menu', profile: 'Profile',
  searchNoResult: 'No matches found', searching: 'Searching…',
  imported: 'Import complete', exported: 'Export complete',
  chooseFile: 'Choose file', note: 'Note', optional: 'optional',
  invoice: 'Invoice', receipt: 'Receipt', balance: 'Balance', paid: 'Paid',
  discount: 'Discount / Waiver', fine: 'Late Fine', dueDate: 'Due Date',
  classesToday: 'Classes Today', examsThisWeek: 'Exams This Week',
  overdue: 'Overdue', upcoming: 'Upcoming', recentPayments: 'Recent Payments',
  topDues: 'Largest Dues', performance: 'Performance',
  commandPalette: 'Command Palette',
  paletteHint: 'Type to jump to a page — Ctrl+K opens this palette, Ctrl+B collapses the menu',
  currentTotal: 'Current total', inRange: 'In selected range',
  rangeNote: 'Collection, billing, expenses, attendance, enquiries, exams and events follow the selected range. Student, teacher, batch and course counts and total due are current totals.',
  examsInRange: 'Exams in Range', eventsInRange: 'Events in Range',
  port: 'Port', latency: 'Latency',
};

const bn: typeof en = {
  appName: 'MERQO কোচিং ম্যানেজমেন্ট স্যুট', tagline: 'কোচিং ও ইনস্টিটিউট ব্যবস্থাপনা',
  dashboard: 'ড্যাশবোর্ড', admission: 'ভর্তি', people: 'শিক্ষার্থী ও শিক্ষক', academic: 'একাডেমিক',
  exam: 'পরীক্ষা', finance: 'অর্থ ব্যবস্থাপনা', library: 'লাইব্রেরি', admin: 'প্রশাসন',
  reports: 'রিপোর্ট ও বিশ্লেষণ', settings: 'সেটিংস', printStudio: 'প্রিন্ট স্টুডিও',
  attendanceGrid: 'উপস্থিতির তালিকা', marksEntry: 'নম্বর এন্ট্রি', mcqRunner: 'এমসিকিউ টেস্ট',
  feeCollection: 'ফি আদায় ও বকেয়া', routineGrid: 'সাপ্তাহিক রুটিন',
  search: 'খুঁজুন', searchAll: 'শিক্ষার্থী, শিক্ষক, কোর্স, বিল খুঁজুন…',
  add: 'নতুন যোগ করুন', edit: 'সম্পাদনা', delete: 'মুছুন', save: 'সংরক্ষণ', cancel: 'বাতিল', close: 'বন্ধ করুন',
  view: 'দেখুন', print: 'প্রিন্ট', exportCsv: 'CSV রপ্তানি', importCsv: 'CSV আমদানি',
  refresh: 'রিফ্রেশ', loading: 'লোড হচ্ছে…', noData: 'কোনো রেকর্ড পাওয়া যায়নি', all: 'সব',
  actions: 'কার্যক্রম', page: 'পৃষ্ঠা', of: '/', perPage: 'প্রতি পৃষ্ঠায়', total: 'মোট',
  confirmDelete: 'এই রেকর্ডটি মুছে ফেলবেন? এটি ফেরত আনা যাবে না।',
  saved: 'সফলভাবে সংরক্ষিত হয়েছে', deleted: 'মুছে ফেলা হয়েছে', error: 'কিছু একটা সমস্যা হয়েছে',
  required: 'এই ঘরটি পূরণ করা আবশ্যক', select: 'নির্বাচন করুন…', yes: 'হ্যাঁ', no: 'না',
  from: 'থেকে', to: 'পর্যন্ত', today: 'আজ', last7: 'গত ৭ দিন', last30: 'গত ৩০ দিন',
  thisMonth: 'এই মাস', custom: 'নির্দিষ্ট সময়', date: 'তারিখ', status: 'অবস্থা', filter: 'ফিল্টার',
  sortAsc: 'ঊর্ধ্বক্রম', sortDesc: 'নিম্নক্রম', clear: 'মুছুন', apply: 'প্রয়োগ করুন',
  login: 'সাইন ইন', logout: 'সাইন আউট', username: 'ইউজারনেম', password: 'পাসওয়ার্ড',
  welcomeBack: 'আবার স্বাগতম', loginSub: 'আপনার ইনস্টিটিউট পরিচালনা করতে সাইন ইন করুন',
  setup: 'প্রথমবারের সেটআপ', setupSub: 'আপনার ইনস্টিটিউট ও অ্যাডমিন অ্যাকাউন্ট তৈরি করুন',
  instituteName: 'ইনস্টিটিউটের নাম', ownerName: 'মালিকের নাম', adminAccount: 'অ্যাডমিন অ্যাকাউন্ট',
  fullName: 'পুরো নাম', seedDemo: 'নমুনা ডেমো ডেটা লোড করুন (SSC, HSC, ভর্তি, IELTS, IT)',
  seedDemoHint: 'সব মডিউল ঘুরে দেখার জন্য স্পষ্টভাবে চিহ্নিত নমুনা ডেটা। পরে নতুন করে শুরু করা যাবে।',
  startFresh: 'খালি ইনস্টিটিউট দিয়ে শুরু করুন', createInstitute: 'ইনস্টিটিউট তৈরি করে এগিয়ে যান',
  activation: 'লাইসেন্স অ্যাক্টিভেশন', activationSub: 'এই কম্পিউটারের জন্য দেওয়া লাইসেন্স কী লিখুন',
  licenseKey: 'লাইসেন্স কী', activate: 'অ্যাক্টিভেট করুন', deviceToken: 'ডিভাইস টোকেন',
  deviceTokenHint: 'এই কম্পিউটারের লাইসেন্স কী পেতে টোকেনটি MERQO-তে পাঠান।',
  uploadKeyFile: 'কী ফাইল আপলোড (.txt)', copy: 'কপি', copied: 'কপি হয়েছে',
  bridgeError: 'MERQO ডেস্কটপ সার্ভিসের সঙ্গে সংযোগ করা যাচ্ছে না',
  bridgeErrorSub: 'MERQO একটি ইনস্টল করা Windows অ্যাপ্লিকেশন হিসেবে চলে। অনুগ্রহ করে MERQO অ্যাপটি চালু করুন — সাধারণ ব্রাউজারে এই ইন্টারফেস চলবে না এবং এর বদলে কোনো নমুনা ডেটা দেখানো হয় না।',
  retry: 'আবার চেষ্টা করুন', demoBanner: 'ডেমো — শুধু দেখার জন্য: নমুনা ইনস্টিটিউটের ডেটা, পরিবর্তন বন্ধ আছে। মন খুলে ঘুরে দেখুন; প্রিন্ট, রপ্তানি ও খোঁজা চলবে।',
  productOf: 'A Product Of MERQO Online', owner: 'মালিক', contact: 'যোগাযোগ',
  greetingMorning: 'শুভ সকাল', greetingAfternoon: 'শুভ অপরাহ্ন', greetingEvening: 'শুভ সন্ধ্যা',
  students: 'শিক্ষার্থী', activeStudents: 'সক্রিয় শিক্ষার্থী', teachers: 'শিক্ষক', batches: 'ব্যাচ',
  courses: 'কোর্স', newEnquiries: 'নতুন অনুসন্ধান', attendanceToday: 'আজকের উপস্থিতি',
  present: 'উপস্থিত', absent: 'অনুপস্থিত', late: 'দেরি', leave: 'ছুটি', excused: 'ক্ষমাযোগ্য',
  collected: 'আদায়', billed: 'বিল হয়েছে', due: 'বকেয়া / পাওনা', advance: 'অগ্রিম',
  expenses: 'খরচ', income: 'আয়', net: 'নিট', upcomingExams: 'আসন্ন পরীক্ষা',
  todaysClasses: 'আজকের ক্লাস', notifications: 'নোটিফিকেশন', calendar: 'ক্যালেন্ডার',
  followUps: 'ফলো-আপ বাকি', duesDue: 'ফি বকেয়া', collectionTrend: 'আদায়ের ধারা',
  attendanceTrend: 'উপস্থিতির ধারা', enrolmentByCourse: 'কোর্স অনুযায়ী শিক্ষার্থী',
  financeSummary: 'অর্থের সারসংক্ষেপ', quickActions: 'দ্রুত কাজ',
  newStudent: 'নতুন শিক্ষার্থী', newEnquiry: 'নতুন অনুসন্ধান', collectFee: 'ফি আদায়',
  markAttendance: 'উপস্থিতি দিন', newExam: 'নতুন পরীক্ষা', viewAll: 'সব দেখুন',
  noNotifications: 'এখনই মনোযোগ দেওয়ার মতো কিছু নেই', noClasses: 'কোনো ক্লাস নির্ধারিত নেই',
  noEvents: 'আসন্ন কোনো ইভেন্ট নেই', passRate: 'পাসের হার', avgScore: 'গড় নম্বর',
  markAll: 'সবাইকে চিহ্নিত করুন', saveAttendance: 'উপস্থিতি সংরক্ষণ', selectBatch: 'ব্যাচ নির্বাচন করুন',
  selectExam: 'পরীক্ষা নির্বাচন করুন', selectStudent: 'শিক্ষার্থী নির্বাচন করুন', selectTest: 'এমসিকিউ টেস্ট নির্বাচন করুন',
  written: 'লিখিত', mcq: 'এমসিকিউ', practical: 'ব্যবহারিক', viva: 'মৌখিক', grace: 'গ্রেস',
  obtained: 'প্রাপ্ত নম্বর', merit: 'মেধাক্রম', grade: 'গ্রেড', gpa: 'জিপিএ',
  saveMarks: 'নম্বর সংরক্ষণ', approve: 'অনুমোদন', approved: 'অনুমোদিত',
  startTest: 'টেস্ট শুরু করুন', submitTest: 'টেস্ট জমা দিন', timeLeft: 'বাকি সময়',
  question: 'প্রশ্ন', answered: 'উত্তর দেওয়া', unanswered: 'উত্তর দেওয়া হয়নি', correct: 'সঠিক',
  wrong: 'ভুল', score: 'স্কোর', rank: 'অবস্থান', result: 'ফলাফল',
  negativeMarking: 'প্রতিটি ভুল উত্তরের জন্য নেগেটিভ মার্ক প্রযোজ্য',
  confirmSubmit: 'এখনই টেস্ট জমা দেবেন? পরে উত্তর বদলানো যাবে না।',
  amount: 'পরিমাণ', method: 'পেমেন্টের মাধ্যম', account: 'অ্যাকাউন্ট', reference: 'রেফারেন্স',
  collect: 'পেমেন্ট আদায় করুন', outstanding: 'বকেয়া বিল', dueList: 'বকেয়ার তালিকা',
  generateInvoices: 'মাসিক বিল তৈরি করুন', period: 'মাস (YYYY-MM)',
  waive: 'মওকুফ', refund: 'ফেরত', studentLedger: 'শিক্ষার্থীর হিসাব',
  routineConflict: 'সময়সূচিতে সংঘর্ষ পাওয়া গেছে', day: 'বার', time: 'সময়', room: 'রুম',
  subject: 'বিষয়', teacher: 'শিক্ষক', batch: 'ব্যাচ',
  reportType: 'রিপোর্টের ধরন', runReport: 'রিপোর্ট দেখুন', summary: 'সারসংক্ষেপ',
  profitLoss: 'লাভ-ক্ষতি', balanceSheet: 'ব্যালেন্স সারসংক্ষেপ', trialBalance: 'রেওয়ামিল',
  cashFlow: 'নগদ প্রবাহ', payrollReport: 'বেতন', attendanceReport: 'উপস্থিতি',
  examReport: 'পরীক্ষা / মেধাতালিকা', duesReport: 'বকেয়া ও আদায়', admissionReport: 'ভর্তি',
  document: 'নথি', preview: 'প্রিভিউ', generate: 'তৈরি করুন',
  printHint: 'নথি ও রেকর্ড বেছে এ-ফোর প্রিভিউ তৈরি করুন, তারপর প্রিন্ট করুন।',
  general: 'সাধারণ', modules: 'মডিউল', users: 'ব্যবহারকারী ও রোল', backup: 'ব্যাকআপ ও রিস্টোর',
  lan: 'LAN / একাধিক কম্পিউটার', about: 'সম্পর্কে',
  language: 'ভাষা', instituteProfile: 'ইনস্টিটিউটের প্রোফাইল', logo: 'ইনস্টিটিউটের লোগো',
  uploadLogo: 'লোগো আপলোড', removeLogo: 'লোগো সরান',
  moduleHint: 'মডিউল চালু বা বন্ধ করুন। বন্ধ মডিউল সবার মেনু থেকে লুকিয়ে যাবে।',
  role: 'রোল', permissions: 'অনুমতি', createUser: 'ব্যবহারকারী তৈরি', createRole: 'রোল তৈরি',
  changePassword: 'পাসওয়ার্ড বদলান', currentPassword: 'বর্তমান পাসওয়ার্ড', newPassword: 'নতুন পাসওয়ার্ড',
  createBackup: 'এখনই ব্যাকআপ নিন', restore: 'রিস্টোর', backups: 'উপলব্ধ ব্যাকআপ',
  backupHint: 'ব্যাকআপে পুরো ইনস্টিটিউটের ডেটাবেস থাকে। রিস্টোর করলে বর্তমান ডেটা বদলে যাবে — আগে নতুন ব্যাকআপ নিন।',
  branchExport: 'শাখার ডেটা রপ্তানি', branchImport: 'শাখার ডেটা আমদানি',
  lanHint: 'আপনার বিশ্বস্ত অফিস নেটওয়ার্কে একাধিক কম্পিউটারে একটি ডেটাবেস ব্যবহার করুন (পোর্ট ৪৭৮২২)।',
  startHost: 'হোস্ট হিসেবে চালু করুন', stopHost: 'হোস্ট বন্ধ করুন', connectClient: 'হোস্টে সংযোগ করুন',
  disconnect: 'সংযোগ বিচ্ছিন্ন করুন', hostAddress: 'হোস্টের ঠিকানা (IP)', mode: 'মোড',
  standalone: 'একক', host: 'হোস্ট', client: 'ক্লায়েন্ট', connected: 'সংযুক্ত',
  developer: 'ডেভেলপার', version: 'সংস্করণ', license: 'লাইসেন্স', licensedTo: 'লাইসেন্সপ্রাপ্ত',
  expires: 'মেয়াদ শেষ', lifetime: 'আজীবন', notLicensed: 'অ্যাক্টিভেট করা হয়নি',
  aboutText: 'MERQO কোচিং ম্যানেজমেন্ট স্যুট — বাংলাদেশের কোচিং সেন্টার ও ইনস্টিটিউটের জন্য সম্পূর্ণ অফলাইন ব্যবস্থাপনা: ভর্তি, ব্যাচ, রুটিন, উপস্থিতি, পরীক্ষা, এমসিকিউ টেস্ট, ফি, বেতন, লাইব্রেরি, প্রিন্টিং ও রিপোর্ট। আপনার ডেটা আপনার কম্পিউটারেই থাকে।',
  allRights: 'সর্বস্বত্ব সংরক্ষিত।',
  collapse: 'মেনু গুটিয়ে নিন', expand: 'মেনু খুলুন', profile: 'প্রোফাইল',
  searchNoResult: 'কোনো মিল পাওয়া যায়নি', searching: 'খোঁজা হচ্ছে…',
  imported: 'আমদানি সম্পন্ন', exported: 'রপ্তানি সম্পন্ন',
  chooseFile: 'ফাইল বেছে নিন', note: 'নোট', optional: 'ঐচ্ছিক',
  invoice: 'বিল', receipt: 'রসিদ', balance: 'ব্যালেন্স', paid: 'পরিশোধিত',
  discount: 'ছাড় / মওকুফ', fine: 'বিলম্ব জরিমানা', dueDate: 'শেষ তারিখ',
  classesToday: 'আজকের ক্লাস', examsThisWeek: 'এ সপ্তাহের পরীক্ষা',
  overdue: 'মেয়াদোত্তীর্ণ', upcoming: 'আসন্ন', recentPayments: 'সাম্প্রতিক পেমেন্ট',
  topDues: 'সবচেয়ে বেশি বকেয়া', performance: 'ফলাফল বিশ্লেষণ',
  commandPalette: 'কমান্ড প্যালেট',
  paletteHint: 'পেজে যেতে লিখুন — Ctrl+K এই প্যালেট খুলবে, Ctrl+B মেনু গুটিয়ে নেবে',
  currentTotal: 'বর্তমান মোট', inRange: 'নির্বাচিত সময়ে',
  rangeNote: 'আদায়, বিল, খরচ, উপস্থিতি, অনুসন্ধান, পরীক্ষা ও ইভেন্ট নির্বাচিত সময় অনুযায়ী দেখানো হয়। শিক্ষার্থী, শিক্ষক, ব্যাচ ও কোর্সের সংখ্যা এবং মোট বকেয়া বর্তমান মোট।',
  examsInRange: 'নির্বাচিত সময়ের পরীক্ষা', eventsInRange: 'নির্বাচিত সময়ের ইভেন্ট',
  port: 'পোর্ট', latency: 'লেটেন্সি',
};

export type TKey = keyof typeof en;
export const DICTS = { en, bn };

/** Display labels for stored English option values (values themselves stay Latin/English in DB). */
const OPTION_BN: Record<string, string> = {
  Active: 'সক্রিয়', Inactive: 'নিষ্ক্রিয়', Pending: 'অপেক্ষমাণ', Graduated: 'স্নাতক', Dropped: 'ঝরে পড়েছে',
  Transferred: 'স্থানান্তরিত', Alumni: 'প্রাক্তন', Archived: 'আর্কাইভ', Upcoming: 'আসন্ন', Completed: 'সম্পন্ন',
  Available: 'উপলব্ধ', Maintenance: 'রক্ষণাবেক্ষণ', Unavailable: 'অনুপলব্ধ', 'On Leave': 'ছুটিতে',
  Present: 'উপস্থিত', Absent: 'অনুপস্থিত', Late: 'দেরি', Leave: 'ছুটি', Excused: 'ক্ষমাযোগ্য',
  Scheduled: 'নির্ধারিত', Cancelled: 'বাতিল', Rescheduled: 'পুনর্নির্ধারিত', Ongoing: 'চলমান',
  'Result Published': 'ফলাফল প্রকাশিত', Draft: 'খসড়া', Live: 'লাইভ', Closed: 'বন্ধ',
  Unpaid: 'অপরিশোধিত', Partial: 'আংশিক', Paid: 'পরিশোধিত', Waived: 'মওকুফ', Refunded: 'ফেরত দেওয়া',
  Reversed: 'বিপরীত এন্ট্রি', Generated: 'তৈরি হয়েছে', Approved: 'অনুমোদিত', Rejected: 'প্রত্যাখ্যাত',
  Issued: 'ইস্যু হয়েছে', Revoked: 'বাতিল হয়েছে', Returned: 'ফেরত এসেছে', Lost: 'হারিয়ে গেছে',
  Overdue: 'মেয়াদোত্তীর্ণ', Open: 'খোলা', Submitted: 'জমা হয়েছে', Missing: 'জমা হয়নি',
  Evaluated: 'মূল্যায়িত', 'In Progress': 'চলমান', New: 'নতুন', Contacted: 'যোগাযোগ হয়েছে',
  Interested: 'আগ্রহী', 'Follow-up Required': 'ফলো-আপ দরকার', 'Admission Confirmed': 'ভর্তি নিশ্চিত',
  'Not Interested': 'আগ্রহী নন', Male: 'পুরুষ', Female: 'নারী', Other: 'অন্যান্য',
  Saturday: 'শনিবার', Sunday: 'রবিবার', Monday: 'সোমবার', Tuesday: 'মঙ্গলবার',
  Wednesday: 'বুধবার', Thursday: 'বৃহস্পতিবার', Friday: 'শুক্রবার',
  Cash: 'নগদ', Bank: 'ব্যাংক', Card: 'কার্ড', 'Other MFS': 'অন্যান্য এমএফএস',
  Easy: 'সহজ', Medium: 'মাঝারি', Hard: 'কঠিন', Regular: 'নিয়মিত', Special: 'বিশেষ', Extra: 'অতিরিক্ত',
  Expense: 'খরচ', 'Other Income': 'অন্যান্য আয়', Student: 'শিক্ষার্থী', Teacher: 'শিক্ষক', Staff: 'স্টাফ',
  Published: 'প্রকাশিত', Withdrawn: 'প্রত্যাহার', 'Full-time': 'পূর্ণকালীন', 'Part-time': 'খণ্ডকালীন',
  Guest: 'অতিথি', Contract: 'চুক্তিভিত্তিক',
  // Categories, exam/fee/expense kinds, certificates, designations, etc.
  // Every stored select option has a Bengali display label (D-14).
  'Academic Coaching': 'একাডেমিক কোচিং', 'Admission Coaching': 'ভর্তি কোচিং',
  'Job Preparation': 'চাকরির প্রস্তুতি', 'Language Institute': 'ভাষা ইনস্টিটিউট',
  'IT Training': 'আইটি প্রশিক্ষণ', Vocational: 'কারিগরি',
  Class: 'ক্লাস', Grade: 'গ্রেড', Group: 'গ্রুপ', Level: 'লেভেল', Module: 'মডিউল',
  Term: 'টার্ম', Semester: 'সেমিস্টার', Category: 'ক্যাটাগরি',
  SSC: 'এসএসসি', HSC: 'এইচএসসি', IELTS: 'আইইএলটিএস', MCQ: 'এমসিকিউ',
  bKash: 'বিকাশ', Nagad: 'নগদ', Rocket: 'রকেট', Upay: 'উপায়',
  'University Admission': 'বিশ্ববিদ্যালয় ভর্তি', 'Medical Admission': 'মেডিকেল ভর্তি',
  'Engineering Admission': 'প্রকৌশল ভর্তি', BCS: 'বিসিএস', 'Bank Job': 'ব্যাংক চাকরি',
  'Spoken English': 'স্পোকেন ইংরেজি', Computer: 'কম্পিউটার', Programming: 'প্রোগ্রামিং',
  Design: 'ডিজাইন', Freelancing: 'ফ্রিল্যান্সিং',
  Chapter: 'অধ্যায়', Topic: 'টপিক', Lesson: 'পাঠ',
  Classroom: 'ক্লাসরুম', Lab: 'ল্যাব', Projector: 'প্রজেক্টর', Equipment: 'সরঞ্জাম',
  'Fixed Monthly': 'নির্দিষ্ট মাসিক', 'Per Class': 'প্রতি ক্লাসে', 'Per Hour': 'প্রতি ঘণ্টায়',
  'Per Student': 'প্রতি শিক্ষার্থীতে', 'Course Based': 'কোর্সভিত্তিক', Commission: 'কমিশন',
  Receptionist: 'অভ্যর্থনাকারী', Accountant: 'হিসাবরক্ষক', 'Admission Officer': 'ভর্তি কর্মকর্তা',
  'Administrative Officer': 'প্রশাসনিক কর্মকর্তা', 'Examination Controller': 'পরীক্ষা নিয়ন্ত্রক',
  'Office Assistant': 'অফিস সহকারী', 'HR Manager': 'মানবসম্পদ ব্যবস্থাপক',
  'Walk-in': 'সরাসরি এসে', Facebook: 'ফেসবুক', Phone: 'ফোন', Referral: 'সুপারিশে',
  Website: 'ওয়েবসাইট', Poster: 'পোস্টার',
  Exam: 'পরীক্ষা', Sick: 'অসুস্থতা', Casual: 'নৈমিত্তিক', Earned: 'অর্জিত',
  'Class Test': 'ক্লাস টেস্ট', 'Weekly Test': 'সাপ্তাহিক পরীক্ষা', 'Monthly Test': 'মাসিক পরীক্ষা',
  'Model Test': 'মডেল টেস্ট', 'Chapter Test': 'অধ্যায়ভিত্তিক পরীক্ষা', 'Mock Test': 'মক টেস্ট',
  'Half-Yearly': 'অর্ধবার্ষিক', Final: 'ফাইনাল', 'Board Preparation': 'বোর্ড প্রস্তুতি',
  'Admission Test': 'ভর্তি পরীক্ষা', Practical: 'ব্যবহারিক', Viva: 'মৌখিক',
  Assignment: 'অ্যাসাইনমেন্ট', Custom: 'কাস্টম',
  'Multiple Select': 'বহু নির্বাচন', 'True/False': 'সত্য/মিথ্যা', 'Short Answer': 'সংক্ষিপ্ত উত্তর',
  Written: 'লিখিত', 'Fill in the Blanks': 'শূন্যস্থান পূরণ', Matching: 'মিলকরণ',
  Descriptive: 'বর্ণনামূলক',
  'Admission Fee': 'ভর্তি ফি', 'Monthly Tuition': 'মাসিক টিউশন ফি', 'Course Fee': 'কোর্স ফি',
  'Registration Fee': 'নিবন্ধন ফি', 'Examination Fee': 'পরীক্ষার ফি',
  'Model Test Fee': 'মডেল টেস্ট ফি', 'Practical Fee': 'ব্যবহারিক ফি',
  'Training Fee': 'প্রশিক্ষণ ফি', 'Certificate Fee': 'সার্টিফিকেট ফি',
  'Special Class Fee': 'বিশেষ ক্লাসের ফি',
  'Teacher Salary': 'শিক্ষকের বেতন', 'Staff Salary': 'স্টাফের বেতন', 'Office Rent': 'অফিস ভাড়া',
  Electricity: 'বিদ্যুৎ', Internet: 'ইন্টারনেট', Marketing: 'বিপণন', Printing: 'ছাপা',
  Stationery: 'স্টেশনারি', Examination: 'পরীক্ষা',
  Transportation: 'পরিবহন',
  'PDF Notes': 'পিডিএফ নোট', 'Class Notes': 'ক্লাস নোট', Lecture: 'লেকচার',
  'Question Paper': 'প্রশ্নপত্র', 'Answer Sheet': 'উত্তরপত্র', Syllabus: 'সিলেবাস',
  Reference: 'রেফারেন্স', Image: 'ছবি',
  'Course Completion': 'কোর্স সমাপ্তি', Training: 'প্রশিক্ষণ', Participation: 'অংশগ্রহণ',
  Merit: 'মেধা', Achievement: 'অর্জন', Character: 'চারিত্রিক', Testimonial: 'প্রশংসাপত্র',
  Transfer: 'স্থানান্তর', Bonafide: 'প্রত্যয়ন (বোনাফাইড)',
  'Institute-wide': 'ইনস্টিটিউটজুড়ে', Branch: 'শাখা', Course: 'কোর্স', Batch: 'ব্যাচ',
  Teachers: 'শিক্ষকেরা', Students: 'শিক্ষার্থীরা',
  Holiday: 'ছুটির দিন', Admission: 'ভর্তি', 'Class Cancelled': 'ক্লাস বাতিল',
  'Special Class': 'বিশেষ ক্লাস', 'Parent Meeting': 'অভিভাবক সভা',
  'Staff Meeting': 'স্টাফ সভা', Workshop: 'কর্মশালা', Seminar: 'সেমিনার',
  admin: 'অ্যাডমিন', teacher: 'শিক্ষক', accountant: 'হিসাবরক্ষক', receptionist: 'অভ্যর্থনাকারী',
};
export const optionLabel = (v: any, lang: Lang) =>
  v === null || v === undefined || v === '' ? '—' : lang === 'bn' ? (OPTION_BN[String(v)] ?? String(v)) : String(v);

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const bnDigits = (s: string | number) => String(s).replace(/[0-9]/g, d => BN_DIGITS[Number(d)]);

/** Number formatting: BN mode Bengali digits, lakh-style grouping kept readable. */
export function fmtNum(v: any, lang: Lang, digits = 0): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return lang === 'bn' ? '০' : '0';
  const s = n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return lang === 'bn' ? bnDigits(s) : s;
}
/** Money stored as integer paisa. */
export function fmtMoney(paisa: any, lang: Lang): string {
  const taka = Number(paisa ?? 0) / 100;
  const s = '৳' + Math.abs(taka).toLocaleString('en-IN', { maximumFractionDigits: Number.isInteger(taka) ? 0 : 2, minimumFractionDigits: Number.isInteger(taka) ? 0 : 2 });
  const out = (taka < 0 ? '-' : '') + s;
  return lang === 'bn' ? bnDigits(out) : out;
}
export const toPaisa = (taka: any) => Math.round(Number(taka || 0) * 100);
export const toTaka = (paisa: any) => Number(paisa ?? 0) / 100;

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
export function fmtDate(v: any, lang: Lang): string {
  if (!v) return '—';
  const d = new Date(String(v).length <= 10 ? String(v) + 'T00:00:00' : v);
  if (isNaN(d.getTime())) return String(v);
  if (lang === 'bn') return bnDigits(`${d.getDate()} ${BN_MONTHS[d.getMonth()]} ${d.getFullYear()}`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtTime(v: any, lang: Lang): string {
  if (!v) return '—';
  const s = String(v);
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return s;
  let h = Number(m[1]); const ap = h >= 12 ? (lang === 'bn' ? 'অপরাহ্ন' : 'PM') : (lang === 'bn' ? 'পূর্বাহ্ন' : 'AM');
  h = h % 12 || 12;
  const out = `${h}:${m[2]} ${ap}`;
  return lang === 'bn' ? bnDigits(out) : out;
}
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface LangCtx {
  lang: Lang; setLang: (l: Lang) => void;
  t: (k: TKey) => string;
  n: (v: any, digits?: number) => string;
  money: (paisa: any) => string;
  date: (v: any) => string;
  time: (v: any) => string;
  opt: (v: any) => string;
}
const Ctx = createContext<LangCtx>(null as any);
export const useLang = () => useContext(Ctx);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try { return (localStorage.getItem('merqo-cm.lang') as Lang) || 'en'; } catch { return 'en'; }
  });
  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('merqo-cm.lang', l); } catch { /* ignore */ }
  };
  useEffect(() => {
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';
    document.documentElement.dataset.lang = lang;
  }, [lang]);
  const value = useMemo<LangCtx>(() => ({
    lang, setLang,
    t: k => DICTS[lang][k] ?? en[k] ?? k,
    n: (v, d) => fmtNum(v, lang, d),
    money: v => fmtMoney(v, lang),
    date: v => fmtDate(v, lang),
    time: v => fmtTime(v, lang),
    opt: v => optionLabel(v, lang),
  }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
