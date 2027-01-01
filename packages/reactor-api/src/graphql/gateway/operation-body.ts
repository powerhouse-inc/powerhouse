const inputs = new WeakMap<Request, Promise<unknown>>();

export function operationBody(request: Request): Promise<unknown> {
  let input = inputs.get(request);
  if (!input) {
    input = request.clone().json();
    inputs.set(request, input);
  }
  return input;
}
