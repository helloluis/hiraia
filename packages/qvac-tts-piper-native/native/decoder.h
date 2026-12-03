// The producer before piper_frames sees the complete phoneme sequence exactly once.
// Decode with real left/right context, discarding the halo and retaining the samples
// in the original order. The two pinned graphs require at most 43 frames (plan generator).
#pragma once
#include <algorithm>
#include <array>
#include <chrono>
#include <fstream>
#include <cstdio>

struct Writer {
  std::ofstream file;
  std::string buffered_path;
  ~Writer() {
    if (!buffered_path.empty()) {
      file.exceptions(std::ios::goodbit);
      if (file.is_open()) file.close();
      std::remove(buffered_path.c_str());
    }
  }
  void open(const std::string& path, uint32_t frames, uint32_t rate, bool buffered) {
    if (buffered) buffered_path = path + ".buffering";
    file.exceptions(std::ios::failbit | std::ios::badbit);
    file.open(buffered ? buffered_path : path, std::ios::binary | std::ios::trunc);
    const uint32_t bytes = frames * 2, riff = bytes + 36, fmt = 16, bps = rate * 2;
    const uint16_t mono = 1, align = 2, bits = 16;
    // All supported native targets are little endian.
    file.write("RIFF",4); write(riff); file.write("WAVEfmt ",8); write(fmt);
    write(mono); write(mono); write(rate); write(bps); write(align); write(bits);
    file.write("data",4); write(bytes);
  }
  template<class T> void write(T v) { file.write(reinterpret_cast<const char*>(&v), sizeof(v)); }
  void pcm(const std::vector<int16_t>& v) {
    file.write(reinterpret_cast<const char*>(v.data()), static_cast<std::streamsize>(v.size() * sizeof(int16_t)));
    file.flush();
  }
  void publish(const std::string& path, bool more_pcm) {
    if (buffered_path.empty()) return;
    file.close();
    if (std::rename(buffered_path.c_str(), path.c_str()) != 0)
      throw std::runtime_error("Cannot expose buffered QVAC speech");
    buffered_path.clear();
    if (more_pcm) file.open(path, std::ios::binary | std::ios::app);
  }
};

constexpr size_t piper_hop = 256, piper_context = 64, piper_rate = 22050;
struct FrameRange { size_t left, right; };

static FrameRange vocoder_window(size_t start, size_t end, size_t frames, bool cropped) {
  const size_t left = start > piper_context ? start-piper_context : 0;
  const size_t right = std::min(frames,end+piper_context);
  if (!cropped) return {left,right};
  // Both pinned vocoders need at most 11 context frames. Keep at least 80
  // frames where available to preserve the original ORT convolution kernel
  // on short edge tiles, including the first and last part of a passage.
  constexpr size_t halo = 16, minimum = 80;
  size_t first = start > halo ? start-halo : 0, last = std::min(frames,end+halo);
  if (last-first < minimum) {
    last = std::min(right,first+minimum);
    first = std::max(left,last > minimum ? last-minimum : 0);
  }
  return {first,last};
}

static size_t next_tile(size_t tile, bool cropped) {
  // Both formats cap the number of frames processed by the high-rate vocoder
  // at 320, including both context halos.
  return std::min<size_t>(cropped ? 288 : 192,tile*2);
}

// Allow for future decoder work and a short scheduling reserve before exposing PCM.
static bool has_playback_lead(size_t ready, size_t tile, size_t frames, double seconds_per_frame, bool cropped) {
  double decode_seconds = 0;
  while (ready < frames) {
    tile = next_tile(tile,cropped);
    const size_t end = std::min(frames,ready+tile);
    const auto range = vocoder_window(ready,end,frames,cropped);
    decode_seconds += (range.right-range.left)*seconds_per_frame*1.25;
    if (decode_seconds+.06 > static_cast<double>(ready*piper_hop)/piper_rate) return false;
    ready = end;
  }
  return true;
}

static void decode_frames(Job* job, OrtMemoryInfo* memory, OrtValue* latent, OrtValue* mask) {
  OrtTensorTypeAndShapeInfo* info = nullptr;
  checked(api->GetTensorTypeAndShape(latent,&info));
  std::unique_ptr<OrtTensorTypeAndShapeInfo,decltype(api->ReleaseTensorTypeAndShapeInfo)> shape(info,api->ReleaseTensorTypeAndShapeInfo);
  size_t rank;
  checked(api->GetDimensionsCount(info,&rank));
  if (rank != 3) throw std::runtime_error("Unexpected Piper acoustic rank");
  int64_t dims[3];
  checked(api->GetDimensions(info,dims,3));
  constexpr size_t hop = piper_hop, context = piper_context, rate = piper_rate;
  if (dims[0] != 1 || dims[1] != 192 || dims[2] < 1 || dims[2] > rate*180/hop)
    throw std::runtime_error("Unexpected Piper acoustic dimensions");
  float* data = nullptr;
  checked(api->GetTensorMutableData(latent,reinterpret_cast<void**>(&data)));
  const size_t frames = static_cast<size_t>(dims[2]), channels = static_cast<size_t>(dims[1]);
  OrtTensorTypeAndShapeInfo* mask_info = nullptr;
  checked(api->GetTensorTypeAndShape(mask, &mask_info));
  std::unique_ptr<OrtTensorTypeAndShapeInfo,decltype(api->ReleaseTensorTypeAndShapeInfo)> mask_guard(mask_info, api->ReleaseTensorTypeAndShapeInfo);
  size_t mask_count = 0;
  checked(api->GetTensorShapeElementCount(mask_info, &mask_count));
  if (mask_count != frames) throw std::runtime_error("Unexpected Piper frame mask");
  float* mask_data = nullptr;
  checked(api->GetTensorMutableData(mask, reinterpret_cast<void**>(&mask_data)));
  const bool to_file = !job->partial.empty();
  const bool cropped = to_file && job->model->windowed_vocoder;
  int64_t first_frame = 0, past_last_frame = 0;
  auto index_input = [&](int64_t* number) {
    OrtValue* value = nullptr;
    if (cropped) {
      const int64_t shape[] = {1};
      checked(api->CreateTensorWithDataAsOrtValue(memory,number,sizeof(*number),shape,1,
        ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64,&value));
    }
    return std::unique_ptr<OrtValue,decltype(api->ReleaseValue)>(value,api->ReleaseValue);
  };
  auto first_input = index_input(&first_frame), end_input = index_input(&past_last_frame);
  const size_t total = frames * hop, silence = (rate * job->pause_ms + 500)/1000;
  Writer writer;
  if (!to_file) job->samples.reserve(total);
  size_t tile = to_file ? 48 : frames;
  std::vector<float> slice;
  std::vector<int16_t> pcm;
  size_t rms_n = 0;
  double rms_sum = 0;
  double seconds_per_frame = 0;
  for (size_t start=0; start < frames; ) {
    if (job->cancelled) return;
    const auto began = std::chrono::steady_clock::now();
    const size_t end=std::min(frames,start+tile);
    const size_t left = start>context ? start-context : 0, right=std::min(frames,end+context);
    const size_t width=right-left;
    const auto vocoder = vocoder_window(start,end,frames,cropped);
    first_frame = static_cast<int64_t>(vocoder.left-left);
    past_last_frame = static_cast<int64_t>(vocoder.right-left);
    const size_t vocoder_frames = vocoder.right-vocoder.left;
    slice.resize(channels*width);
    for (size_t c=0;c<channels;++c)
      std::copy_n(data+c*frames+left,width,slice.data()+c*width);
    int64_t input_shape[] = {1,dims[1],static_cast<int64_t>(width)};
    OrtValue* input = nullptr;
    checked(api->CreateTensorWithDataAsOrtValue(memory,slice.data(),slice.size()*sizeof(float),input_shape,3,
      ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&input));
    std::unique_ptr<OrtValue,decltype(api->ReleaseValue)> input_guard(input,api->ReleaseValue);
    int64_t mask_shape[] = {1, 1, static_cast<int64_t>(width)};
    OrtValue* sliced_mask = nullptr;
    checked(api->CreateTensorWithDataAsOrtValue(memory, mask_data + left, width*sizeof(float), mask_shape, 3,
      ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &sliced_mask));
    std::unique_ptr<OrtValue,decltype(api->ReleaseValue)> slice_guard(sliced_mask, api->ReleaseValue);
    const OrtValue* inputs[] = {input, sliced_mask, first_input.get(), end_input.get()};
    const char* names[] = {"piper_frames", "piper_mask", "piper_vocoder_start", "piper_vocoder_end"};
    const char* out[] = {"output"};
    OrtValue* value = nullptr;
    checked(api->Run(job->model->decoder,job->options,names,inputs,cropped ? 4 : 2,out,1,&value));
    std::unique_ptr<OrtValue,decltype(api->ReleaseValue)> output_guard(value,api->ReleaseValue);
    OrtTensorTypeAndShapeInfo* out_shape = nullptr;
    checked(api->GetTensorTypeAndShape(value,&out_shape));
    std::unique_ptr<OrtTensorTypeAndShapeInfo,decltype(api->ReleaseTensorTypeAndShapeInfo)> out_guard(out_shape,api->ReleaseTensorTypeAndShapeInfo);
    size_t count=0; checked(api->GetTensorShapeElementCount(out_shape,&count));
    if (count != vocoder_frames * hop) throw std::runtime_error("Unexpected Piper decoder sample count");
    float* wave=nullptr; checked(api->GetTensorMutableData(value,reinterpret_cast<void**>(&wave)));
    const size_t n=(end-start)*hop;
    wave+=(start-vocoder.left)*hop;
    if (to_file) pcm.resize(n);
    for (size_t i=0;i<n;++i) {
      if (!std::isfinite(wave[i])) throw std::runtime_error("Non-finite speech output");
      if (to_file) {
        const double v=std::clamp(static_cast<double>(wave[i]),-1.,1.);
        pcm[i]=static_cast<int16_t>(v*(v<0?32768.:32767.));
        if ((start*hop+i)%std::max<size_t>(1,total/8192)==0) { rms_sum+=v*v; ++rms_n; }
      }
    }
    if (to_file) {
      bool publish_after_write = false;
      if (!start || !writer.buffered_path.empty()) {
        const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count();
        seconds_per_frame = std::max(seconds / vocoder_frames, seconds_per_frame * .85);
        const bool ready = has_playback_lead(end, tile, frames, seconds_per_frame, cropped);
        if (!start) writer.open(job->partial,static_cast<uint32_t>(total+silence),rate,!ready);
        else publish_after_write = ready && end < frames;
      }
      writer.pcm(pcm);
      if (publish_after_write) writer.publish(job->partial,true);
    } else job->samples.insert(job->samples.end(),wave,wave+n);
    start=end;
    tile=next_tile(tile,cropped);
  }
  if (to_file) {
    if (silence) { pcm.assign(silence,0); writer.pcm(pcm); }
    if (!writer.buffered_path.empty()) writer.publish(job->partial,false);
    else writer.file.close();
    job->file_samples=total; job->rms=std::sqrt(rms_sum/std::max<size_t>(1,rms_n));
  }
}

