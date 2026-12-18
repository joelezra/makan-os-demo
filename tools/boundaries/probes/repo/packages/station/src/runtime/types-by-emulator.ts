// probe: E12
interface Emulators {
  readonly scale: { probe(): Promise<string> };
}

export type Scale = Emulators['scale'];
