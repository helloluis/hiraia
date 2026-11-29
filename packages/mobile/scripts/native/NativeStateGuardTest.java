package com.swmansion.reanimated;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/** Exercises the actual patched guard without Android or timing-dependent UI automation. */
public final class NativeStateGuardTest {
  private static final AtomicReference<Throwable> failure = new AtomicReference<>();

  private static void check(boolean condition, String message) {
    if (!condition) throw new AssertionError(message);
  }

  private static void await(CountDownLatch latch) {
    try { check(latch.await(5, TimeUnit.SECONDS), "Timed out waiting for test barrier"); }
    catch (InterruptedException e) { throw new AssertionError(e); }
  }

  private static Thread start(Runnable operation) {
    Thread thread = new Thread(() -> {
      try { operation.run(); } catch (Throwable e) { failure.compareAndSet(null, e); }
    });
    thread.setDaemon(true);
    thread.start();
    return thread;
  }

  private static void join(Thread thread) throws Exception {
    thread.join(5000);
    check(!thread.isAlive(), "Guard deadlocked");
    if (failure.get() != null) throw new AssertionError(failure.get());
  }

  private static void readerAndTeardown() throws Exception {
    NativeStateGuard guard = new NativeStateGuard();
    CountDownLatch reading = new CountDownLatch(1), release = new CountDownLatch(1);
    AtomicInteger destroyed = new AtomicInteger();
    Thread reader = start(() -> guard.run(() -> { reading.countDown(); await(release); }));
    await(reading);
    Thread writer = start(() -> guard.invalidate(destroyed::incrementAndGet));
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
    while (writer.getState() != Thread.State.WAITING && System.nanoTime() < deadline) Thread.yield();
    check(writer.getState() == Thread.State.WAITING, "Teardown must wait for the active reader");
    check(destroyed.get() == 0, "Destroyed native state under a reader");
    check(guard.call(-1, () -> 42) == -1, "Admitted a new reader after invalidation began");
    release.countDown();
    join(reader); join(writer);
    guard.invalidate(destroyed::incrementAndGet);
    check(destroyed.get() == 1, "Teardown must run once");
    check(guard.call(false, () -> true) == false, "Called destroyed state");
  }

  private static void uiNeverWaitsForWriter() throws Exception {
    NativeStateGuard guard = new NativeStateGuard();
    CountDownLatch destroying = new CountDownLatch(1), release = new CountDownLatch(1);
    Thread writer = start(() -> guard.invalidate(() -> { destroying.countDown(); await(release); }));
    await(destroying);
    Thread ui = start(() -> check(guard.call(-1, () -> 42) == -1, "Native call during destruction"));
    // The writer deliberately remains blocked. A blocking read would deadlock a worklet UI runtime.
    join(ui);
    release.countDown(); join(writer);
  }

  private static void exceptionAndReentrancy() throws Exception {
    NativeStateGuard guard = new NativeStateGuard();
    check(guard.call(0, () -> guard.call(0, () -> 7)) == 7, "Nested frame callback failed");
    try { guard.run(() -> { throw new IllegalStateException("test"); }); }
    catch (IllegalStateException expected) { check(expected.getMessage().equals("test"), "Wrong error"); }
    AtomicBoolean destroyed = new AtomicBoolean();
    join(start(() -> guard.invalidate(() -> destroyed.set(true))));
    check(destroyed.get(), "Exception leaked read lock");
  }

  private static void concurrentInvalidation() throws Exception {
    NativeStateGuard guard = new NativeStateGuard();
    CountDownLatch begin = new CountDownLatch(1);
    AtomicInteger destroyed = new AtomicInteger();
    List<Thread> writers = new ArrayList<>();
    for (int i = 0; i < 8; i++) writers.add(start(() -> { await(begin); guard.invalidate(destroyed::incrementAndGet); }));
    begin.countDown();
    for (Thread writer : writers) join(writer);
    check(destroyed.get() == 1, "Concurrent teardown ran more than once");
  }

  private static void stressRace() throws Exception {
    for (int round = 0; round < 30; round++) {
      NativeStateGuard guard = new NativeStateGuard();
      AtomicBoolean alive = new AtomicBoolean(true);
      CountDownLatch entered = new CountDownLatch(1);
      List<Thread> readers = new ArrayList<>();
      for (int i = 0; i < 4; i++) readers.add(start(() -> {
        for (int n = 0; n < 200; n++) guard.run(() -> {
          entered.countDown();
          check(alive.get(), "Reader entered destroyed native state");
          Thread.yield();
          check(alive.get(), "Teardown overlapped native operation");
        });
      }));
      await(entered);
      guard.invalidate(() -> alive.set(false));
      for (Thread reader : readers) join(reader);
    }
  }

  public static void main(String[] args) throws Exception {
    readerAndTeardown(); uiNeverWaitsForWriter(); exceptionAndReentrancy();
    concurrentInvalidation(); stressRace();
    System.out.println("PASS: 5 teardown/concurrency checks, including 30 race rounds");
  }
}
