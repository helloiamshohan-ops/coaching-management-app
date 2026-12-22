import { useEffect, useState } from 'react';

export type Lang = 'en' | 'bn';
const en = {
  title: 'MERQO CM License Generator', sub: 'MERQO Coaching Management Suite — issue and verify institute licenses',
  productOf: 'A Product Of MERQO Online',
  keyStatus: 'Signing Key', hasKey: 'Key created', noKey: 'No signing key yet',
  unlocked: 'Unlocked', locked: 'Locked', createKey: 'Create Signing Key',
  unlock: 'Unlock', lock: 'Lock', passphrase: 'Passphrase', confirmPass: 'Confirm Passphrase',
  passHint: 'The private key is encrypted on this computer (scrypt + AES-GCM) and never leaves it. Keep an offline backup of the key store and passphrase — without them no new licenses can be issued.',
  importKey: 'Import Key Store', exportKey: 'Export Key Store', publicKey: 'Public Key (embed in release build)',
  generate: 'Issue License', instituteName: 'Institute Name', ownerName: 'Owner Name',
  instituteId: 'Institute ID', newId: 'New ID', deviceToken: 'Device Token (from the institute PC)',
  type: 'License Type', lifetime: 'Lifetime', term: 'Term (expires)', expires: 'Expiry Date',
  issue: 'Generate License Key', issued: 'License issued', copy: 'Copy', copied: 'Copied',
  download: 'Download .txt', validate: 'Validate a Key', validateBtn: 'Validate',
  valid: 'Valid license', invalid: 'Invalid license', history: 'Issued Licenses',
  searchHistory: 'Search institute, owner, ID…', noHistory: 'No licenses issued yet',
  clearHistory: 'Clear History', issuedAt: 'Issued', device: 'Device', actions: 'Actions',
  bridgeError: 'License service unavailable. Please run the MERQO CM License Generator as the installed Windows app.',
  loading: 'Working…', required: 'Required fields are missing', passMismatch: 'Passphrases do not match',
  language: 'বাংলা', refresh: 'Refresh',
  importReplace: 'A signing key already exists. Importing REPLACES it — licenses issued with the old key will no longer validate here. Export a backup first if unsure. Replace the signing key?',
  historyLocked: 'Unlock the signing key to view issued-license history.',
};
const bn: typeof en = {
  title: 'MERQO CM লাইসেন্স জেনারেটর', sub: 'MERQO কোচিং ম্যানেজমেন্ট স্যুট — ইনস্টিটিউটের লাইসেন্স তৈরি ও যাচাই',
  productOf: 'A Product Of MERQO Online',
  keyStatus: 'সাইনিং কী', hasKey: 'কী তৈরি আছে', noKey: 'এখনো সাইনিং কী নেই',
  unlocked: 'আনলক করা', locked: 'লক করা', createKey: 'সাইনিং কী তৈরি করুন',
  unlock: 'আনলক করুন', lock: 'লক করুন', passphrase: 'পাসফ্রেজ', confirmPass: 'পাসফ্রেজ আবার লিখুন',
  passHint: 'প্রাইভেট কী এই কম্পিউটারেই এনক্রিপ্ট করে রাখা হয় (scrypt + AES-GCM) এবং কখনো বাইরে যায় না। কী স্টোর ও পাসফ্রেজের অফলাইন ব্যাকআপ রাখুন — এগুলো ছাড়া নতুন লাইসেন্স দেওয়া যাবে না।',
  importKey: 'কী স্টোর আমদানি', exportKey: 'কী স্টোর রপ্তানি', publicKey: 'পাবলিক কী (রিলিজ বিল্ডে বসাতে হবে)',
  generate: 'লাইসেন্স ইস্যু করুন', instituteName: 'ইনস্টিটিউটের নাম', ownerName: 'মালিকের নাম',
  instituteId: 'ইনস্টিটিউট আইডি', newId: 'নতুন আইডি', deviceToken: 'ডিভাইস টোকেন (ইনস্টিটিউটের কম্পিউটার থেকে)',
  type: 'লাইসেন্সের ধরন', lifetime: 'আজীবন', term: 'মেয়াদি (মেয়াদ শেষ হবে)', expires: 'মেয়াদ শেষের তারিখ',
  issue: 'লাইসেন্স কী তৈরি করুন', issued: 'লাইসেন্স ইস্যু হয়েছে', copy: 'কপি', copied: 'কপি হয়েছে',
  download: '.txt ডাউনলোড', validate: 'কী যাচাই করুন', validateBtn: 'যাচাই করুন',
  valid: 'সঠিক লাইসেন্স', invalid: 'ভুল লাইসেন্স', history: 'ইস্যু করা লাইসেন্স',
  searchHistory: 'ইনস্টিটিউট, মালিক, আইডি খুঁজুন…', noHistory: 'এখনো কোনো লাইসেন্স ইস্যু হয়নি',
  clearHistory: 'ইতিহাস মুছুন', issuedAt: 'ইস্যুর তারিখ', device: 'ডিভাইস', actions: 'কার্যক্রম',
  bridgeError: 'লাইসেন্স সার্ভিস পাওয়া যাচ্ছে না। অনুগ্রহ করে ইনস্টল করা Windows অ্যাপ হিসেবে MERQO CM লাইসেন্স জেনারেটর চালান।',
  loading: 'কাজ চলছে…', required: 'আবশ্যক ঘর পূরণ করা হয়নি', passMismatch: 'পাসফ্রেজ দুটি মিলছে না',
  language: 'English', refresh: 'রিফ্রেশ',
  importReplace: 'একটি সাইনিং কী ইতিমধ্যে আছে। আমদানি করলে তা বদলে যাবে — পুরোনো কী দিয়ে দেওয়া লাইসেন্স এখানে আর যাচাই হবে না। নিশ্চিত না হলে আগে ব্যাকআপ রপ্তানি করুন। সাইনিং কী বদলাবেন?',
  historyLocked: 'ইস্যু করা লাইসেন্সের ইতিহাস দেখতে সাইনিং কী আনলক করুন।',
};
export type TKey = keyof typeof en;
export const DICTS = { en, bn };

export function useLicenseI18n() {
  const [lang, setLangState] = useState<Lang>(() => {
    try { return (localStorage.getItem('merqo-cm-license.lang') as Lang) || 'en'; } catch { return 'en'; }
  });
  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('merqo-cm-license.lang', l); } catch { /* ignore */ }
  };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return { lang, setLang, t: (k: TKey) => DICTS[lang][k] ?? en[k] };
}
