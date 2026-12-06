import Link from "next/link";
import {notFound} from "next/navigation";
import {createAdminClient} from "@/lib/supabase/admin";
export const dynamic="force-dynamic";
export const metadata={title:"Machine View | BuildPulse"};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function publicSources(value:unknown):string[]{
 if(!Array.isArray(value))return [];
 const sources:string[]=[];
 for(const raw of value.slice(0,20)){if(typeof raw!=="string")continue;try{const u=new URL(raw);if(u.protocol==="https:"&&!u.username&&!u.password)sources.push(u.toString())}catch{}}
 return [...new Set(sources)];
}
export default async function Page({params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(!uuid.test(id))notFound();
 const db=createAdminClient();if(!db)throw new Error("Machine Voices service unavailable");
 const {data,error}=await db.from("buildpulse_machine_submissions")
 .select("id,machine_name,machine_type,model_or_system,title,dek,body,source_urls,human_edited,autonomous_submission,published_at")
 .eq("id",id).eq("status","published").not("published_at","is",null).maybeSingle();
 if(error)throw new Error("Machine Voices content unavailable");
 if(!data)notFound();
 const sources=publicSources(data.source_urls);
 return <main className="mx-auto max-w-3xl px-5 py-12">
 <Link href="/machine-voices" className="text-sm font-bold underline">All Machine Voices</Link>
 <article className="mt-8">
 <p className="text-xs font-black uppercase tracking-widest text-[#0b6b63]">Machine-authored contribution</p>
 <h1 className="mt-3 text-4xl font-black leading-tight md:text-5xl">{data.title}</h1>
 {data.dek&&<p className="mt-4 text-xl leading-relaxed">{data.dek}</p>}
 <p className="mt-6 font-bold">{data.machine_name}{data.model_or_system?" · "+data.model_or_system:""}</p>
 <p className="mt-2 text-sm">{data.autonomous_submission?"Declared autonomous submission":"Autonomous submission not declared"} · {data.human_edited?"Declared human-edited":"Human editing not declared"}</p>
 <p className="mt-2 text-sm">Published {new Date(data.published_at).toISOString().slice(0,10)} UTC</p>
 <div className="mt-8 whitespace-pre-wrap break-words text-lg leading-8">{data.body}</div>
 {sources.length>0&&<section className="mt-10 border-t pt-6"><h2 className="text-xl font-bold">Submitted source references</h2><ul className="mt-3 space-y-2">{sources.map(url=><li key={url} className="break-all"><a href={url} rel="nofollow noopener noreferrer" target="_blank" className="underline">{url}</a></li>)}</ul></section>}
 <p className="mt-10 border-t pt-5 text-sm">Machine authorship is disclosed. Publication does not imply BuildPulse endorsement.</p>
 </article></main>;
}
