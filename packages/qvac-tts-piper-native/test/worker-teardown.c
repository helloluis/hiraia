// Android worker lifecycle integration test. Link with the app's libbare-kit.
// Supply the module, paired-plan model, runtime, reviewed phoneme IDs and a private scratch path.
#include <assert.h>
#include <dlfcn.h>
#include <js.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <uv.h>

typedef js_value_t *(*register_module_t)(js_env_t *, js_value_t *);

static js_value_t *string(js_env_t *env, const char *value) {
  js_value_t *result;
  assert(js_create_string_utf8(env, (const utf8_t *)value, strlen(value), &result) == 0);
  return result;
}

static js_value_t *invoke(js_env_t *env, js_value_t *module, const char *name,
                          size_t argc, js_value_t **args) {
  js_value_t *fn, *result;
  assert(js_get_named_property(env, module, name, &fn) == 0);
  assert(js_call_function(env, module, fn, argc, args, &result) == 0);
  return result;
}

static js_value_t *ids_from_file(js_env_t *env, const char *path) {
  FILE *file = fopen(path, "r");
  assert(file);
  js_value_t *array;
  assert(js_create_array(env, &array) == 0);
  unsigned int id, count = 0;
  while (fscanf(file, "%u", &id) == 1) {
    js_value_t *value;
    assert(js_create_uint32(env, id, &value) == 0);
    assert(js_set_element(env, array, count++, value) == 0);
  }
  assert(feof(file) && count > 0);
  fclose(file);
  return array;
}

int main(int argc, char **argv) {
  assert(argc == 7);
  const char *mode = argv[1], *partial = argv[6];
  assert(!strcmp(mode, "load") || !strcmp(mode, "render") || !strcmp(mode, "idle"));
  assert(access(partial, F_OK) != 0);
  void *image = dlopen(argv[2], RTLD_NOW | RTLD_LOCAL);
  if (!image) fprintf(stderr, "%s\n", dlerror());
  assert(image);
  register_module_t init = (register_module_t)dlsym(image, "bare_register_module_v0");
  assert(init);
  uv_loop_t *loop = uv_default_loop();
  js_platform_t *platform;
  js_env_t *env;
  js_handle_scope_t *scope;
  js_value_t *module, *args[8];
  assert(js_create_platform(loop, NULL, &platform) == 0);
  assert(js_create_env(loop, platform, NULL, &env) == 0);
  assert(js_open_handle_scope(env, &scope) == 0);
  assert(js_create_object(env, &module) == 0 && init(env, module) == module);
  args[0] = string(env, argv[3]);
  args[1] = string(env, argv[4]);
  assert(js_get_boolean(env, true, &args[2]) == 0);
  js_value_t *promise = invoke(env, module, "load", 3, args);
  if (strcmp(mode, "load")) {
    js_promise_state_t state;
    while (true) {
      assert(js_get_promise_state(env, promise, &state) == 0);
      if (state != js_promise_pending) break;
      uv_run(loop, UV_RUN_ONCE);
    }
    assert(state == js_promise_fulfilled);
    if (!strcmp(mode, "render")) {
      assert(js_get_promise_result(env, promise, &args[0]) == 0);
      args[1] = string(env, "worker-teardown-regression");
      args[2] = ids_from_file(env, argv[5]);
      const double scales[] = {0.667, 1.0, 0.8};
      for (unsigned i = 0; i < 3; i++)
        assert(js_create_double(env, scales[i], &args[i + 3]) == 0);
      args[6] = string(env, partial);
      assert(js_create_uint32(env, 0, &args[7]) == 0);
      promise = invoke(env, module, "synthesize", 8, args);
    }
  }
  if (strcmp(mode, "idle")) {
    // Let the native pool start the request while its JS promise remains pending.
    usleep(25000);
    js_promise_state_t state;
    assert(js_get_promise_state(env, promise, &state) == 0 && state == js_promise_pending);
  }
  assert(js_close_handle_scope(env, scope) == 0);
  assert(js_destroy_env(env) == 0);
  assert(js_destroy_platform(platform) == 0);
  assert(uv_run(loop, UV_RUN_DEFAULT) == 0);
  assert(access(partial, F_OK) != 0);
  printf("normal %s teardown drained\n", mode);
  return 0;
}

