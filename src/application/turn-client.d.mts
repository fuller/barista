import type {TurnRequest,TurnResponse} from '../contracts.ts';
export interface TurnRequestOptions {
 signal?:AbortSignal;
 preview?:boolean;
 local?:boolean;
 remote?:boolean;
 fetchImpl?:typeof fetch;
 onTiming?:(event:string)=>void;
}
export function requestTurn(input:TurnRequest,options?:TurnRequestOptions):Promise<TurnResponse>;
