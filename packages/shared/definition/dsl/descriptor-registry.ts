import { getGlobalRegistry } from "../kernel/global-registry.js";
import type { AnyFieldDescriptor, AnyTypeDescriptor } from "./types.js";

type Registry = {
  readonly fieldDescriptors: WeakSet<object>;
  readonly typeDescriptors: WeakSet<object>;
  readonly scalarFactories: WeakSet<object>;
  readonly referenceResolvers: WeakMap<object, () => AnyTypeDescriptor>;
};

const registry = getGlobalRegistry<Registry>(
  "powerhouse.document-model.descriptors.v1",
  () => ({
    fieldDescriptors: new WeakSet<object>(),
    typeDescriptors: new WeakSet<object>(),
    scalarFactories: new WeakSet<object>(),
    referenceResolvers: new WeakMap<object, () => AnyTypeDescriptor>(),
  }),
);

export function registerFieldDescriptor<T extends AnyFieldDescriptor>(
  descriptor: T,
): T {
  registry.fieldDescriptors.add(descriptor);
  return descriptor;
}

export function registerTypeDescriptor<T extends AnyTypeDescriptor>(
  descriptor: T,
): T {
  registry.typeDescriptors.add(descriptor);
  return descriptor;
}

type ScalarFactory = { readonly role: ScalarFactoryRole<string> };

export type ScalarFactoryRole<TCall extends string> =
  `field-use factory; call it, as ${TCall}({ required: true })`;

export function scalarFactoryRole<TCall extends string>(
  call: TCall,
): ScalarFactoryRole<TCall> {
  return `field-use factory; call it, as ${call}({ required: true })`;
}

/** The call a factory's role tells the author to write. */
export function scalarFactoryCall(factory: ScalarFactory): string {
  return factory.role.slice(factory.role.indexOf("call it, as ") + 12);
}

export function registerScalarFactory<T extends object>(factory: T): T {
  registry.scalarFactories.add(factory);
  return factory;
}

export function isFieldDescriptor(value: unknown): value is AnyFieldDescriptor {
  return (
    value !== null &&
    typeof value === "object" &&
    registry.fieldDescriptors.has(value)
  );
}

export function isTypeDescriptor(value: unknown): value is AnyTypeDescriptor {
  return (
    value !== null &&
    typeof value === "object" &&
    registry.typeDescriptors.has(value)
  );
}

export function isScalarFactory(value: unknown): value is ScalarFactory {
  return typeof value === "function" && registry.scalarFactories.has(value);
}

export function registerReference<T extends AnyFieldDescriptor>(
  descriptor: T,
  resolve: () => AnyTypeDescriptor,
): T {
  registry.referenceResolvers.set(descriptor, resolve);
  return descriptor;
}

export function referenceResolver(
  descriptor: object,
): (() => AnyTypeDescriptor) | undefined {
  return registry.referenceResolvers.get(descriptor);
}
