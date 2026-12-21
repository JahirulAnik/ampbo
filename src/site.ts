// Who runs this copy of CircuitNest. Fill this in before publishing the site.
// In Germany (and some other countries) a public website needs a legal notice ("Impressum")
// with the name and postal address of the person responsible, and a way to contact them.
// Leave a field empty and the About page shows that it still needs to be filled in.

export const SITE = {
  name: 'CircuitNest',
  /** Address of the published site, e.g. https://yourname.github.io/circuitnest/ */
  url: '',
  owner: {
    /** Full name of the person responsible for the site. */
    name: '',
    /** Postal address: street and number, postcode and city, country. One line per entry. */
    address: [] as string[],
    /** Contact email address. */
    email: '',
  },
  /**
   * Accounts and online saving (Supabase). The publishable key is meant to be public: it is built into the app,
   * and the database rules (supabase/schema.sql) make sure each person reaches only their own projects.
   * Never put the secret (service_role) key here. Leave both empty to turn accounts off.
   */
  supabase: {
    url: 'https://cfudtlfxsfrfxhhsfebx.supabase.co',
    key: 'sb_publishable_CS9z50voXFZTTPy4_3ccMw_YgTfWXtY',
  },
};

export const legalComplete = () => Boolean(SITE.owner.name && SITE.owner.address.length && SITE.owner.email);
