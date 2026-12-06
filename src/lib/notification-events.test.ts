import { pingUser, subscribeUser } from "./notification-events";

describe("notification-events (in-memory pub/sub)", () => {
  it("delivers a ping to a subscribed user", () => {
    const onPing = jest.fn();
    const unsubscribe = subscribeUser("user-1", onPing);

    pingUser("user-1");

    expect(onPing).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("does not deliver a ping to a different user", () => {
    const onPingA = jest.fn();
    const onPingB = jest.fn();
    const unsubA = subscribeUser("user-a", onPingA);
    const unsubB = subscribeUser("user-b", onPingB);

    pingUser("user-a");

    expect(onPingA).toHaveBeenCalledTimes(1);
    expect(onPingB).not.toHaveBeenCalled();
    unsubA();
    unsubB();
  });

  it("stops delivering pings after unsubscribe", () => {
    const onPing = jest.fn();
    const unsubscribe = subscribeUser("user-2", onPing);
    unsubscribe();

    pingUser("user-2");

    expect(onPing).not.toHaveBeenCalled();
  });

  it("supports multiple subscribers for the same user (e.g. two open tabs)", () => {
    const onPingTab1 = jest.fn();
    const onPingTab2 = jest.fn();
    const unsub1 = subscribeUser("user-3", onPingTab1);
    const unsub2 = subscribeUser("user-3", onPingTab2);

    pingUser("user-3");

    expect(onPingTab1).toHaveBeenCalledTimes(1);
    expect(onPingTab2).toHaveBeenCalledTimes(1);
    unsub1();
    unsub2();
  });

  it("a ping for a user with no subscribers is a no-op (doesn't throw)", () => {
    expect(() => pingUser("nobody-listening")).not.toThrow();
  });
});
