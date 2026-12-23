// Who runs this copy of Diodebench. The legal notice on the About page and its link at the bottom of every page
// are made from it. As long as the name or the email address is empty, the website shows neither.
// In Germany (and some other countries) a public website needs a legal notice ("Impressum")
// with the name and postal address of the person responsible, and a way to contact them.

export const SITE = {
  name: 'Diodebench',
  /** Address of the published site. */
  url: 'https://diodebench.vercel.app/',
  owner: {
    /** Full name of the person responsible for the site. */
    name: '',
    /** Postal address: street and number, postcode and city, country. One line per entry. */
    address: [] as string[],
    /** Contact email address. */
    email: '',
    /** The person's own website, or empty. */
    website: '',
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
  /**
   * Shows "or with your email" in the login window. Off until an email service sends the login emails (supabase/SETUP.md, section 4):
   * before that, Supabase writes only to the members of the project. Login with GitHub always works.
   */
  emailLogin: false,
};

export const hasLegalNotice = () => Boolean(SITE.owner.name && SITE.owner.email);
