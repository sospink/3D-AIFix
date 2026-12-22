export type EntryMode = 'home' | 'production';
/** Marketing is the default entry; explicit business links retain their destination through sign-in. */
export function entryMode(search: string): EntryMode {
  const params = new URLSearchParams(search);
  if (params.get('demo') === '1') return 'home';
  const page = params.get('page');
  return page && page !== 'home' ? 'production' : 'home';
}
