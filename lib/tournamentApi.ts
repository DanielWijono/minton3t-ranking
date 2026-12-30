import { supabase } from "./supabaseClient";
import type { EventRow, Match, MatchDraft, Pair, PointHistoryRow, PointsRow } from "./tournament";

async function paged<T>(table: string, fields: string, order: string[], filter?: { column: string; value: string }): Promise<T[]> {
    const rows: T[] = [];
    const size = 500;
    for (let offset=0;;offset+=size) {
        let query=supabase.from(table).select(fields);
        if (filter) query=query.eq(filter.column,filter.value);
        for (const col of order) query=query.order(col);
        const { data,error }=await query.range(offset,offset+size-1);
        if (error) throw new Error(error.message);
        const page=(data??[]) as unknown as T[];
        rows.push(...page);
        if(page.length<size)return rows;
    }
}
async function rpc<T>(name: string, args: Record<string,unknown>): Promise<T> {
    const {data,error}=await supabase.rpc(name,args);
    if(error)throw new Error(error.message);
    return data as T;
}
export const fetchEvents=()=>paged<EventRow>("tournaments","id,code,name,event_date,created_at",["event_date","id"]);
export const fetchPairs=(id:string)=>paged<Pair>("tournament_pairs","id,tournament_id,player_a_id,player_b_id",["id"],{column:"tournament_id",value:id});
export const fetchMatches=(id:string)=>paged<Match>("tournament_matches","id,tournament_id,round,played_at,pair_a_id,pair_b_id,score_a,score_b,is_bye,created_at",["created_at","id"],{column:"tournament_id",value:id});
export const fetchPoints=(id?:string)=>paged<PointsRow>("minton_tournament_points","tournament_id,player_id,full_name,alternate_name,username,played,wins,losses,byes,points",["tournament_id","player_id"],id?{column:"tournament_id",value:id}:undefined);
export const fetchPointHistory=(playerId:string)=>paged<PointHistoryRow>("minton_tournament_point_history","tournament_id,player_id,match_id,side,round,played_at,created_at,score_for,score_against,result,points,partner_name,opponent_a_name,opponent_b_name",["played_at","created_at","match_id","side"],{column:"player_id",value:playerId});
export const createEvent=(code:string,name:string,date:string)=>rpc<string>("minton_tournament_create",{p_code:code,p_name:name,p_date:date});
export const addPair=(event:string,a:string,b:string)=>rpc<string>("minton_tournament_add_pair",{p_event:event,p_player_a:a,p_player_b:b});
export const editPair=(event:string,pair:string,a:string,b:string)=>rpc<string>("minton_tournament_edit_pair",{p_event:event,p_pair:pair,p_player_a:a,p_player_b:b});
export const createPlayer=(name:string,nickname:string)=>rpc<string>("minton_tournament_create_player",{p_name:name,p_nickname:nickname||null});
export const saveMatch=(event:string,id:string,d:MatchDraft,edit:boolean)=>rpc<string>("minton_tournament_save_match",{p_event:event,p_id:id,p_round:d.round,p_date:d.date,p_a:d.a,p_b:d.bye?null:d.b,p_score_a:d.bye?null:Number(d.sa),p_score_b:d.bye?null:Number(d.sb),p_bye:d.bye,p_edit:edit});
export const removeResult=(event:string,id:string,kind:"pair"|"match")=>rpc<void>("minton_tournament_remove",{p_event:event,p_id:id,p_kind:kind});
