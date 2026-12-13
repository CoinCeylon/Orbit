// Types for lib/koios.mjs, so TypeScript code (onchain/) can import it.
export declare const KOIOS_URL: string;
export type KoiosUtxo = {
  tx_hash: string;
  tx_index: number;
  address: string;
  value: string;
  datum_hash: string | null;
  inline_datum: { bytes: string | null; value: unknown } | null;
  reference_script: unknown;
  asset_list: { policy_id: string; asset_name: string; quantity: string }[] | null;
};
export type CheckerUtxo = { address: string; amount: { unit: string; quantity: string }[]; inline_datum: string | null };
export declare function koios(path: string, body?: unknown): Promise<any[]>;
export declare function tipHeight(): Promise<number>;
export declare function toUtxo(utxo: unknown, datums?: Record<string, string>): CheckerUtxo;
export declare function fetchTransaction(hash: string): Promise<{ blockHeight: number; inputs: CheckerUtxo[]; outputs: CheckerUtxo[] }>;
export declare function inlineDatumBytes(utxos: KoiosUtxo[]): Promise<Record<string, string>>;
export declare function fetchAddressUtxos(address: string): Promise<KoiosUtxo[]>;
export declare function confirmations(hash: string): Promise<number>;
export declare function submitTx(cborHex: string): Promise<string>;
