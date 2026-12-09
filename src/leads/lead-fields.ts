import type { MetaLeadField } from '../meta/lead-fetcher.js';

export interface LeadContact {
  fullName: string | null;
  email: string | null;
  phone: string | null;
}

/**
 * Liest Name, E-Mail und Telefon aus den Formularfeldern.
 * Meta verwendet für Standardfragen feste Feldnamen (`full_name`, `email`, `phone_number`);
 * bei getrennten Namensfeldern wird `first_name` + `last_name` zusammengesetzt.
 */
export function extractContact(fields: MetaLeadField[]): LeadContact {
  const value = (name: string): string | null => {
    const raw = fields.find((field) => field.name === name)?.values[0]?.trim();
    return raw ? raw : null;
  };

  const splitName = [value('first_name'), value('last_name')].filter(Boolean).join(' ');

  return {
    fullName: value('full_name') ?? (splitName || null),
    email: value('email'),
    phone: value('phone_number') ?? value('phone'),
  };
}
