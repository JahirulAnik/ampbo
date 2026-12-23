// Who runs this copy of Diodebench. The legal notice on the About page is made from it.
// In Germany (and some other countries) a public website needs a legal notice ("Impressum")
// with the name and postal address of the person responsible, and a way to contact them.
// Without a name and an email address, the About page shows that it still needs to be filled in.

export const SITE = {
  name: 'Diodebench',
  /** Address of the published site. */
  url: 'https://diodebench.vercel.app/',
  owner: {
    /** Full name of the person responsible for the site. */
    name: 'Md Jahirul Islam Anik',
    /** Postal address: street and number, postcode and city, country. One line per entry. */
    address: [] as string[],
    /** Contact email address. */
    email: 'contact.jahirulanik@gmail.com',
    /** The person's own website, or empty. */
    website: 'https://www.jahirulanik.com',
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

export const hasLegalNotice = () => Boolean(SITE.owner.name && SITE.owner.email);
