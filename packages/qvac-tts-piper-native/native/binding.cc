// Native runner for the qvac-tts-piper QVAC plugin: Piper-format VITS voices on ONNX Runtime.
// Inference runs on libuv workers, so the QVAC worker's JS thread stays free, and
// RunOptionsSetTerminate cancels the exact active run.
//
// Derived from Hiraia Reader's packages/qvac-reader-vits/native/binding.cc (MIT, Copyright (c) 2026
// Hiraia Reader contributors). Changes: inference scales are passed per request instead of being
// fixed, token ids are limited by the caller's symbol table rather than to 255, and the module name.
#include <bare.h>
#include <js.h>
#include <uv.h>
#include <onnxruntime_c_api.h>
#include <atomic>
#include <cmath>
#include <cstring>
#include <dlfcn.h>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

static const OrtApi* api = nullptr;
static OrtEnv* ort_env = nullptr;
static std::mutex api_mutex;
static void checked(OrtStatus* status) {
  if (!status) return;
  std::string message = api->GetErrorMessage(status);
  api->ReleaseStatus(status);
  throw std::runtime_error(message);
}
static void initialize(const std::string& library) {
  std::lock_guard<std::mutex> lock(api_mutex);
  if (api) return;
  auto handle = dlopen(library.c_str(), RTLD_NOW | RTLD_LOCAL);
  if (!handle) throw std::runtime_error("Cannot load the bundled ONNX Runtime");
  auto base = reinterpret_cast<const OrtApiBase* (*)()>(dlsym(handle, "OrtGetApiBase"));
  if (!base) throw std::runtime_error("Missing ONNX Runtime C API");
  api = base()->GetApi(ORT_API_VERSION);
  if (!api) throw std::runtime_error("Unsupported ONNX Runtime API version");
  checked(api->CreateEnv(ORT_LOGGING_LEVEL_WARNING, "qvac-tts-piper", &ort_env));
}
struct Job;
struct Model {
  OrtSession* session = nullptr;
  OrtSession* decoder = nullptr;
  bool windowed_vocoder = false;
  std::mutex mutex;
  Job* current = nullptr;
  ~Model() { if (decoder) api->ReleaseSession(decoder); if (session) api->ReleaseSession(session); }
};
// Each Bare environment owns its own handles. Its event loop drains native
// requests before the deferred teardown releases the worker.
struct WorkerState {
  std::map<uint32_t, std::shared_ptr<Model>> models;
  std::set<Job*> jobs;
  uint32_t next_model = 1;
  js_deferred_teardown_t* teardown = nullptr;
};
struct Job {
  uv_work_t work{};
  js_env_t* env;
  js_deferred_t* deferred;
  WorkerState* worker;
  std::shared_ptr<Model> model;
  uint32_t handle;
  bool loading;
  std::string path, library, request, error, partial;
  bool tiled = false;
  uint32_t pause_ms = 0;
  size_t file_samples = 0;
  double rms = 0;
  std::vector<int64_t> ids;
  std::vector<float> samples;
  float scales[3] = {.667f, 1.f, .8f};
  OrtRunOptions* options = nullptr;
  std::atomic<bool> cancelled{false};
  ~Job() { if (options) api->ReleaseRunOptions(options); }
};
static std::string string_arg(js_env_t* env, js_value_t* value) {
  size_t length = 0;
  if (js_get_value_string_utf8(env, value, nullptr, 0, &length) || length > 8192)
    throw std::runtime_error("Invalid native string argument");
  std::vector<char> text(length + 1);
  if (js_get_value_string_utf8(env, value, reinterpret_cast<utf8_t*>(text.data()), text.size(), &length))
    throw std::runtime_error("Invalid native string argument");
  if (std::strlen(text.data()) != length) throw std::runtime_error("Embedded NUL");
  return std::string(text.data(), length);
}
static WorkerState& callback_state(js_env_t* env, js_callback_info_t* info, size_t& argc, js_value_t** args) {
  void* data = nullptr;
  if (js_get_callback_info(env, info, &argc, args, nullptr, &data) || !data)
    throw std::runtime_error("Missing Piper worker");
  auto& state = *static_cast<WorkerState*>(data);
  if (state.teardown) throw std::runtime_error("Piper worker is closing");
  return state;
}
static std::shared_ptr<Model> model_arg(WorkerState& state, js_env_t* env, js_value_t* value, uint32_t& handle) {
  if (js_get_value_uint32(env, value, &handle) || !state.models.count(handle))
    throw std::runtime_error("Speech model is not loaded");
  return state.models.at(handle);
}
static void finish_teardown_if_idle(WorkerState* state) {
  if (!state->teardown || !state->jobs.empty()) return;
  auto handle = state->teardown;
  delete state;
  js_finish_deferred_teardown_callback(handle);
}
static void teardown_worker(js_deferred_teardown_t* handle, void* data) {
  auto state = static_cast<WorkerState*>(data);
  state->teardown = handle;
  for (auto job : state->jobs) {
    job->cancelled = true;
    if (job->options) {
      auto status = api->RunOptionsSetTerminate(job->options);
      if (status) api->ReleaseStatus(status);
    }
    // Requests already running will complete on this loop. They retain their
    // model and options, and their completion must not enter the JS isolate.
    uv_cancel(reinterpret_cast<uv_req_t*>(&job->work));
  }
  state->models.clear();
  finish_teardown_if_idle(state);
}
#include "decoder.h"

static void execute(uv_work_t* work) {
  auto job = static_cast<Job*>(work->data);
  try {
    if (job->cancelled) return;
    if (job->loading) {
      initialize(job->library);
      OrtSessionOptions* options = nullptr;
      checked(api->CreateSessionOptions(&options));
      try {
        checked(api->SetIntraOpNumThreads(options, 2));
        checked(api->SetInterOpNumThreads(options, 1));
        checked(api->SetSessionGraphOptimizationLevel(options, ORT_ENABLE_ALL));
        if (job->tiled) {
          const std::string dir=job->path.substr(0,job->path.find_last_of('/')+1);
          // Version 3 trims only redundant vocoder frames. Version 2 plan pairs
          // keep their original input signature and processing windows.
          job->model->windowed_vocoder = std::ifstream(dir + "piper-v3-encoder.plan").good();
          const std::string prefix = dir + (job->model->windowed_vocoder ? "piper-v3-" : "piper-v2-");
          checked(api->CreateSession(ort_env,(prefix+"encoder.plan").c_str(),options,&job->model->session));
          if (!job->cancelled) checked(api->CreateSession(ort_env,(prefix+"decoder.plan").c_str(),options,&job->model->decoder));
        } else checked(api->CreateSession(ort_env, job->path.c_str(), options, &job->model->session));
      } catch (...) { api->ReleaseSessionOptions(options); throw; }
      api->ReleaseSessionOptions(options);
      return;
    }
    if (job->cancelled) return;
    OrtMemoryInfo* memory = nullptr;
    OrtValue* inputs[3] = {nullptr, nullptr, nullptr};
    OrtValue* result[2] = {nullptr, nullptr};
    OrtValue*& output = result[0];
    OrtTensorTypeAndShapeInfo* shape = nullptr;
    auto cleanup = [&]() {
      if (shape) api->ReleaseTensorTypeAndShapeInfo(shape);
      for (auto value : result) if (value) api->ReleaseValue(value);
      for (auto input : inputs) if (input) api->ReleaseValue(input);
      if (memory) api->ReleaseMemoryInfo(memory);
    };
    try {
      checked(api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &memory));
      const int64_t count = static_cast<int64_t>(job->ids.size());
      const int64_t ids_shape[2] = {1, count}, len_shape[1] = {1}, scale_shape[1] = {3};
      int64_t length[1] = {count};
      float* scales = job->scales;
      checked(api->CreateTensorWithDataAsOrtValue(memory, job->ids.data(), count * sizeof(int64_t), ids_shape, 2, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64, &inputs[0]));
      checked(api->CreateTensorWithDataAsOrtValue(memory, length, sizeof(length), len_shape, 1, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64, &inputs[1]));
      checked(api->CreateTensorWithDataAsOrtValue(memory, scales, 3 * sizeof(float), scale_shape, 1, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &inputs[2]));
      const char* names[3] = {"input", "input_lengths", "scales"};
      const char* outputs[] = {job->model->decoder ? "piper_frames" : "output", "piper_mask"};
      checked(api->Run(job->model->session, job->options, names, inputs, 3, outputs, job->model->decoder ? 2 : 1, result));
      if (!job->cancelled && job->model->decoder) {
        decode_frames(job, memory, output, result[1]);
      } else if (!job->cancelled) {
        checked(api->GetTensorTypeAndShape(output, &shape));
        size_t size = 0;
        checked(api->GetTensorShapeElementCount(shape, &size));
        if (!size || size > 22050 * 180) throw std::runtime_error("Invalid speech sample count");
        float* data = nullptr;
        checked(api->GetTensorMutableData(output, reinterpret_cast<void**>(&data)));
        job->samples.assign(data, data + size);
        for (float value : job->samples) if (!std::isfinite(value)) throw std::runtime_error("Non-finite speech output");
      }
      cleanup();
    } catch (...) { cleanup(); throw; }
  } catch (const std::exception& e) { if (!job->cancelled) job->error = e.what(); }
}
static void completed(uv_work_t* work, int status) {
  std::unique_ptr<Job> job(static_cast<Job*>(work->data));
  if (!job->loading) {
    std::lock_guard<std::mutex> lock(job->model->mutex);
    if (job->model->current == job.get()) job->model->current = nullptr;
  }
  auto state = job->worker;
  if (!job->partial.empty() && (job->cancelled || !job->error.empty() || status < 0))
    std::remove(job->partial.c_str());
  if (state->teardown) {
    state->jobs.erase(job.get());
    job.reset();
    finish_teardown_if_idle(state);
    return;
  }
  js_handle_scope_t* scope;
  js_open_handle_scope(job->env, &scope);
  js_value_t* result;
  if (status < 0 && !job->cancelled) job->error = "Speech worker failed";
  if (!job->error.empty()) {
    if (job->loading) state->models.erase(job->handle);
    js_value_t* message;
    js_create_string_utf8(job->env, reinterpret_cast<const utf8_t*>(job->error.c_str()), job->error.size(), &message);
    js_create_error(job->env, nullptr, message, &result);
    js_reject_deferred(job->env, job->deferred, result);
  } else if (job->loading) {
    js_create_uint32(job->env, job->handle, &result);
    js_resolve_deferred(job->env, job->deferred, result);
  } else if (!job->partial.empty()) {
    js_value_t *count, *rms;
    js_create_object(job->env,&result);
    js_create_uint32(job->env,job->cancelled?0:static_cast<uint32_t>(job->file_samples),&count);
    js_create_double(job->env,job->rms,&rms);
    js_set_named_property(job->env,result,"samples",count);
    js_set_named_property(job->env,result,"rms",rms);
    js_resolve_deferred(job->env,job->deferred,result);
  } else {
    js_value_t* buffer; void* data;
    size_t count = job->cancelled ? 0 : job->samples.size();
    js_create_arraybuffer(job->env, count * sizeof(float), &data, &buffer);
    if (count) std::memcpy(data, job->samples.data(), count * sizeof(float));
    js_create_typedarray(job->env, js_float32array, count, buffer, 0, &result);
    js_resolve_deferred(job->env, job->deferred, result);
  }
  js_close_handle_scope(job->env, scope);
  state->jobs.erase(job.get());
  job.reset();
  finish_teardown_if_idle(state);
}
static js_value_t* queue(WorkerState& state, js_env_t* env, std::unique_ptr<Job> job) {
  js_value_t* promise;
  js_create_promise(env, &job->deferred, &promise);
  job->env = env; job->worker = &state; job->work.data = job.get();
  state.jobs.insert(job.get());
  uv_loop_t* loop; js_get_env_loop(env, &loop);
  int status = uv_queue_work(loop, &job->work, execute, completed);
  if (status) { job->error = "Cannot queue speech work"; auto raw = job.release(); completed(&raw->work, status); }
  else job.release();
  return promise;
}
static js_value_t* load(js_env_t* env, js_callback_info_t* info) {
  try {
    size_t argc = 3; js_value_t* args[3]; auto& state = callback_state(env, info, argc, args);
    if (argc < 2) throw std::runtime_error("load requires model and runtime paths");
    auto job = std::make_unique<Job>(); job->loading = true; job->path = string_arg(env, args[0]); job->library = string_arg(env, args[1]);
    if (argc == 3 && js_get_value_bool(env,args[2],&job->tiled)) throw std::runtime_error("Invalid plan option");
    job->handle = state.next_model++; job->model = std::make_shared<Model>(); state.models[job->handle] = job->model;
    return queue(state, env, std::move(job));
  } catch (const std::exception& e) { js_throw_error(env, nullptr, e.what()); return nullptr; }
}
static js_value_t* synthesize(js_env_t* env, js_callback_info_t* info) {
  try {
    size_t argc = 8; js_value_t* args[8]; auto& state = callback_state(env, info, argc, args);
    if (argc != 6 && argc != 8) throw std::runtime_error("synthesize requires model, request, IDs and three scales");
    auto job = std::make_unique<Job>(); job->loading = false; job->model = model_arg(state, env, args[0], job->handle); job->request = string_arg(env, args[1]);
    if (argc == 8) {
      if (!job->model->decoder) throw std::runtime_error("Model has no progressive decoder");
      job->partial=string_arg(env,args[6]);
      if (job->partial.empty() || js_get_value_uint32(env,args[7],&job->pause_ms) || job->pause_ms>10000)
        throw std::runtime_error("Invalid progressive WAV output");
    }
    uint32_t count;
    if (js_get_array_length(env, args[2], &count) || !count || count > 4096) throw std::runtime_error("Invalid phoneme count");
    for (uint32_t i = 0; i < count; i++) {
      js_value_t* item; double value;
      if (js_get_element(env, args[2], i, &item) || js_get_value_double(env, item, &value) || !std::isfinite(value) || value != std::floor(value) || value < 0 || value > 65535)
        throw std::runtime_error("Invalid phoneme ID");
      job->ids.push_back(static_cast<int64_t>(value));
    }
    for (int i = 0; i < 3; i++) {
      double scale;
      if (js_get_value_double(env, args[3 + i], &scale) || !std::isfinite(scale) || scale < 0 || scale > 8 || (i == 1 && scale == 0))
        throw std::runtime_error("Invalid inference scale");
      job->scales[i] = static_cast<float>(scale);
    }
    checked(api->CreateRunOptions(&job->options));
    { std::lock_guard<std::mutex> lock(job->model->mutex);
      if (job->model->current) throw std::runtime_error("Speech model is busy");
      job->model->current = job.get();
    }
    return queue(state, env, std::move(job));
  } catch (const std::exception& e) { js_throw_error(env, nullptr, e.what()); return nullptr; }
}
static js_value_t* cancel(js_env_t* env, js_callback_info_t* info) {
  try {
    size_t argc = 2; js_value_t* args[2]; auto& state = callback_state(env, info, argc, args);
    if (argc != 2) throw std::runtime_error("cancel requires model and request");
    uint32_t handle; auto model = model_arg(state, env, args[0], handle); auto request = string_arg(env, args[1]);
    std::lock_guard<std::mutex> lock(model->mutex);
    auto job = model->current; bool matched = job && job->request == request;
    if (matched) { job->cancelled = true; checked(api->RunOptionsSetTerminate(job->options)); }
    js_value_t* result; js_get_boolean(env, matched, &result); return result;
  } catch (const std::exception& e) { js_throw_error(env, nullptr, e.what()); return nullptr; }
}
static js_value_t* unload(js_env_t* env, js_callback_info_t* info) {
  try {
    size_t argc = 1; js_value_t* args[1]; auto& state = callback_state(env, info, argc, args);
    if (argc != 1) throw std::runtime_error("unload requires model");
    uint32_t handle; auto model = model_arg(state, env, args[0], handle);
    { std::lock_guard<std::mutex> lock(model->mutex);
      if (model->current) { model->current->cancelled = true; checked(api->RunOptionsSetTerminate(model->current->options)); }
    }
    state.models.erase(handle);
    js_value_t* result; js_get_undefined(env, &result); return result;
  } catch (const std::exception& e) { js_throw_error(env, nullptr, e.what()); return nullptr; }
}
static js_value_t* piper_exports(js_env_t* env, js_value_t* result) {
  const struct { const char* name; js_function_cb callback; } functions[] = {
    {"load", load}, {"synthesize", synthesize}, {"cancel", cancel}, {"unload", unload}
  };
  auto state = std::make_unique<WorkerState>();
  if (js_add_deferred_teardown_callback(env, teardown_worker, state.get(), nullptr)) return nullptr;
  auto owner = state.release();
  for (auto entry : functions) {
    js_value_t* fn;
    js_create_function(env, entry.name, std::strlen(entry.name), entry.callback, owner, &fn);
    js_set_named_property(env, result, entry.name, fn);
  }
  js_value_t* version;
  js_create_uint32(env, 2, &version);
  js_set_named_property(env, result, "progressiveWavVersion", version);
  return result;
}
BARE_MODULE(qvac_tts_piper_native, piper_exports)
