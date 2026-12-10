// PostgreSQL timestamptz supports microseconds; Date.parse alone discards them.
// Accept the explicit-offset ISO representation used by the database API.
export function databaseInstant(value:unknown):bigint|null{
 if(typeof value!=="string")return null;
 const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(value);
 if(!m||m[0]!==value)return null;
 const [year,month,day,hour,minute,second]=m.slice(1,7).map(Number);
 if(year<1||month<1||month>12||day<1||day>31||hour>23||minute>59||second>59)return null;
 const date=new Date(0);
 date.setUTCFullYear(year,month-1,day);date.setUTCHours(hour,minute,second,0);
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;
 let offset=0;
 const zone=m[8];
 if(zone!=="Z"){
  const digits=zone.slice(1).replace(":","");
  const h=Number(digits.slice(0,2)),n=Number(digits.slice(2)||"0");
  if(h>23||n>59)return null;
  offset=(zone[0]==="-"?-1:1)*(h*60+n);
 }
 const micros=BigInt((m[7]??"").padEnd(6,"0"));
 return BigInt(date.getTime()-offset*60000)*BigInt(1000)+micros;
}
export function sameDatabaseInstant(a:unknown,b:unknown):boolean{
 if(a===null||a===undefined)return b===null||b===undefined;
 const x=databaseInstant(a),y=databaseInstant(b);
 return x!==null&&y!==null&&x===y;
}
