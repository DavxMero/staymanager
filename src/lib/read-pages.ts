// Supabase range endpoints are inclusive. Always supply a deterministic order.
export async function readPages<T>(query: {
  range: (first: number, last: number) => PromiseLike<{data: T[] | null; error: unknown}>
}) {
  const data:T[]=[]
  const size=500
  for (;;) {
    const result=await query.range(data.length,data.length+size-1)
    if (result.error) throw result.error
    if (!result.data) throw new Error('No result returned')
    data.push(...result.data)
    if (result.data.length<size) return {data,error:null}
  }
}
