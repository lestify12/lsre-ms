import "server-only";
import { getDb } from "../db";

export async function listCommunities() {
  return getDb().selectFrom("communities").select(["id", "name", "nameAr"]).orderBy("name").execute();
}

export async function listBuildings() {
  return getDb()
    .selectFrom("buildings")
    .innerJoin("communities", "communities.id", "buildings.communityId")
    .select(["buildings.id", "buildings.name", "buildings.communityId", "communities.name as communityName"])
    .orderBy("communities.name")
    .orderBy("buildings.name")
    .execute();
}
