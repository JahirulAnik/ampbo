// Who runs this copy of CircuitNest. Fill this in before publishing the site.
// In Germany (and some other countries) a public website needs a legal notice ("Impressum")
// with the name and postal address of the person responsible, and a way to contact them.
// Leave a field empty and the About page shows that it still needs to be filled in.

export const SITE = {
  name: 'CircuitNest',
  /** Address of the published site, e.g. https://yourname.github.io/circuitnest/ */
  url: '',
  /** Link to the source code, e.g. https://github.com/yourname/circuitnest */
  source: '',
  owner: {
    /** Full name of the person responsible for the site. */
    name: '',
    /** Postal address: street and number, postcode and city, country. One line per entry. */
    address: [] as string[],
    /** Contact email address. */
    email: '',
  },
};

export const legalComplete = () => Boolean(SITE.owner.name && SITE.owner.address.length && SITE.owner.email);
