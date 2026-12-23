import { getProfileMaterialsListMaterialsQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { dropFromLessons } from "./lessonList.ts";

const key = getProfileMaterialsListMaterialsQueryKey("p1");
const answer = (...ids: string[]) => ({ status: 200, data: { items: ids.map((id) => ({ id })) } });

describe("dropFromLessons", () => {
  it("takes the removed Material out of the list of its Profile", () => {
    const client = new QueryClient();
    client.setQueryData(key, answer("m1", "m2"));
    dropFromLessons(client, "p1", "m1");
    expect(client.getQueryData(key)).toEqual(answer("m2"));
  });

  it("leaves a list that was not read, or an answer with a reason, as it is", () => {
    const client = new QueryClient();
    dropFromLessons(client, "p1", "m1");
    expect(client.getQueryData(key)).toBeUndefined();
    const refused = { status: 404, data: { message: "Нет" } };
    client.setQueryData(key, refused);
    dropFromLessons(client, "p1", "m1");
    expect(client.getQueryData(key)).toBe(refused);
  });
});
