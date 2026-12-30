import { defineConfig } from "orval";

const input = "./openapi/@typespec/openapi3/openapi.yaml";

export default defineConfig({
  server: {
    input,
    output: {
      mode: "split",
      target: "./src/server/api.ts",
      client: "hono",
      clean: false,
      override: {
        // Handlers are hand-written and never overwritten (smart mode keeps bodies).
        hono: { handlers: "../../apps/api/src/handlers" },
        operations: {
          // A boolean query value needs this, for each operation that has one.
          Materials_deleteMaterial: {
            zod: {
              preprocess: {
                query: { path: "./readQueryBooleans.ts", name: "readQueryBooleans" },
              },
            },
          },
        },
      },
    },
  },
  // The shapes of model answers that no operation carries: the API builds strict schemas from them.
  models: {
    input: {
      target: input,
      filters: {
        mode: "include",
        schemas: ["DigestAnswer", "NormCheckAnswer", "RuleCheckAnswer", "WordTranslationAnswer"],
      },
    },
    output: { schemas: { path: "./src/models/models.zod.ts", type: "zod", mode: "single" } },
  },
  client: {
    input,
    output: {
      mode: "split",
      target: "./src/client/api.ts",
      client: "fetch",
    },
  },
  web: {
    input,
    output: {
      mode: "split",
      target: "./src/react-query/api.ts",
      client: "react-query",
      httpClient: "fetch",
      override: {
        query: {
          // A change refreshes the lists and cards the screens read.
          mutationInvalidates: [
            {
              onMutations: ["materialsConfirmUpload"],
              invalidates: ["materialsGetMaterial", "profileMaterialsListMaterials"],
            },
            {
              onMutations: ["materialsDeleteMaterial"],
              invalidates: ["profileMaterialsListMaterials"],
            },
            {
              onMutations: ["materialsRetryMaterial", "materialsAnalyzeAnyway", "teamRedoMaterial"],
              invalidates: [
                "materialsGetMaterial",
                "materialsListMessages",
                "profileMaterialsListMaterials",
              ],
            },
            {
              onMutations: ["retrySource"],
              invalidates: [
                "materialsGetMaterial",
                "materialsListMessages",
                "profileMaterialsListMaterials",
              ],
            },
            {
              onMutations: ["profileMaterialsCreateMaterial"],
              invalidates: ["profileMaterialsListMaterials"],
            },
            {
              onMutations: [
                "profilesCreateProfile",
                "profilesReadRemovalMessage",
                "invitationsCreateAccount",
                "invitationsJoinClass",
              ],
              invalidates: ["profilesListProfiles"],
            },
            { onMutations: ["tutorClassesCreateClass"], invalidates: ["tutorClassesListClasses"] },
            {
              onMutations: ["tutorClassesAddLearner", "tutorClassesRemoveLearner"],
              invalidates: ["tutorClassesListClasses", "tutorClassesGetJournal"],
            },
            { onMutations: ["tutorClassesCreateLink"], invalidates: ["tutorClassesGetLearner"] },
            {
              onMutations: ["tutorClassesCorrectLesson", "tutorClassesGiveLesson"],
              invalidates: ["tutorClassesListLessons", "tutorClassesGetJournal"],
            },
          ],
        },
      },
    },
  },
});
