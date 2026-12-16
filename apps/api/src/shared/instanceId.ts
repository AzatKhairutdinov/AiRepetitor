/** The id of the Workflow instance that processes a Material. Shared by every scope that wakes it. */
export const instanceId = (materialId: string) => `material-${materialId}`;
