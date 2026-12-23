// What a component cleanup's change remembers (component cleanup, 23 Dec; design D146): the parts it joins, the question when the
// agent wasn't sure, and what was checked. The page, the card and Apply all read this.
/** The agent's grouping: which places, and what they are called */
export type PartAsk = { /** What a person calls it: "Error message" */ title: string; /** GhostButton */ name: string; /** One line on what it is for */ purpose?: string
  looks: { id: string; /** Its name when there is more than one look */ variant?: string; /** The places meant, by number; all of them when left out */ places?: number[] }[] }

export type PartPlace = { file: string; line: number; /** The look it has, when there is more than one */ look: string; says: string; does: string }
export type PartOrigin = {
  kind: 'part'; thread?: string
  /** What the person calls it: "Error message" */ title: string
  /** The component, and the file it goes in */ name: string; file: string
  /** What was asked of Declar, kept so Apply can write it again and find it the same */ ask: PartAsk
  places: PartPlace[]
  /** Its kinds, when the agent isn't sure they are one thing: the question on the page. The answer clears it */
  question?: { kinds: { /** "Button" */ what: string; places: number; /** "Opens sign-in" */ does: string; /** Made-up words for its card, where the kind's own words say nothing: "Alexandra Montgomery-Williams" */ example?: string }[]; /** What the places have in common, and how many there are of each kind */ about?: string }
  /** What Declar will run to check it, while it waits for the person's OK: "npm run build and npm run dev" */ runs?: string
  /** What was checked, in a copy of the app; a change without it can't be applied */ proof?: PartProof
}
export type PartProof = {
  /** Every place's code draws what it drew */ places: number
  /** The app's own build ran with the change in */ built?: true; /** Its types were checked, with nothing new wrong */ typed?: true
  /** The pages opened before and after, and the looks they were opened in: Light, Dark */ pages: string[]; modes: string[]
  /** The places that showed on those pages, by number */ seen: number[]
  /** Each look before and after, as files in the captures folder (/capture?file=) */ pictures: { look: string; before: string; after: string; /** What comes after, in the app's Dark, when it has one */ dark?: string }[]
}
