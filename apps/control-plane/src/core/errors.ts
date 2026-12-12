/** An error whose message is safe and useful to show to the Discord user. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}
