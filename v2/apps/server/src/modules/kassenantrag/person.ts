// Kassenantrag — every gendered word of the letter, the reason and the evidence sheet, from ONE
// place: the salutation of the insured person the letter is for (person 1: Kundendaten `salutation`;
// person 2 of a two-person offer: `partnerSalutation`).
//  Herr → „unseres Kunden“, „der Versicherte“, „er“, „die Vollmacht des Versicherten“, „Eigentümer“
//  Frau → „unserer Kundin“, „die Versicherte“, „sie“, „die Vollmacht der Versicherten“, „Eigentümerin“
//  anything else (Familie, empty) → neutral: „der versicherten Person“, „die versicherte Person“, „sie“

export type Gender = "m" | "f" | "n";
export interface Person {
  nom: string; dat: string; acc: string; he: string; him: string; it: string; Nom: string;
  /** after „im Auftrag“ (genitive, with the noun): „unseres Kunden“ / „unserer Kundin“ / „der versicherten Person“ */
  client: string;
  /** genitive of the insured: „des Versicherten“ / „der Versicherten“ / „der versicherten Person“ */
  gen: string;
  /** the label in front of the name in the letter head: „Versicherter“ / „Versicherte“ / „Versicherte Person“ */
  label: string;
}

export const genderOf = (salutation: string): Gender => (/^\s*herr/i.test(salutation) ? "m" : /^\s*frau/i.test(salutation) ? "f" : "n");

const PERSONS: Record<Gender, Person> = {
  m: { nom: "der Versicherte", dat: "den Versicherten", acc: "den Versicherten", he: "er", him: "ihm", it: "ihn", Nom: "Der Versicherte", client: "unseres Kunden", gen: "des Versicherten", label: "Versicherter" },
  f: { nom: "die Versicherte", dat: "die Versicherte", acc: "die Versicherte", he: "sie", him: "ihr", it: "sie", Nom: "Die Versicherte", client: "unserer Kundin", gen: "der Versicherten", label: "Versicherte" },
  n: { nom: "die versicherte Person", dat: "die versicherte Person", acc: "die versicherte Person", he: "sie", him: "ihr", it: "sie", Nom: "Die versicherte Person", client: "der versicherten Person", gen: "der versicherten Person", label: "Versicherte Person" },
};
export const personOf = (salutation: string): Person => PERSONS[genderOf(salutation)];
