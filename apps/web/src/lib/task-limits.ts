/** The most characters that the server takes in the name of a task. */
export const taskNameLimit = 500;

/** The most characters that the server takes in a description of a task. */
export const taskDescriptionLimit = 10_000;

/** Whether the server would refuse these words of a task. */
export const isTooLong = (name: string, description: string): boolean =>
  name.length > taskNameLimit || description.length > taskDescriptionLimit;
