cmake_minimum_required(VERSION 3.20)
project(aifix_pmp_fill LANGUAGES CXX)
if(POLICY CMP0135)
  cmake_policy(SET CMP0135 NEW)
endif()
include(FetchContent)
set(pmp_revision 1c0820b19bfbd6eb1e92859f5194e477e044c848)
FetchContent_Declare(pmp_src
  URL https://codeload.github.com/pmp-library/pmp-library/tar.gz/${pmp_revision}
  URL_HASH SHA256=52425cd3b7c63adfda999d59563d6e5048cf1e742f2aa6b57aa5c623d131f53e
  SOURCE_SUBDIR unused)
FetchContent_MakeAvailable(pmp_src)
set(src ${pmp_src_SOURCE_DIR}/src)
set(eigen ${pmp_src_SOURCE_DIR}/external/eigen-5.0.1)

# Upstream's final cap-removal sweep also flips edges of the input collar.
# Restrict it to patch edges, as in the other remeshing sweeps.
file(READ ${src}/pmp/algorithms/hole_filling.cpp hole_code)
set(old "if (mesh_.is_flip_ok(e))")
string(FIND "${hole_code}" "${old}" cap_check)
if(cap_check EQUAL -1)
  message(FATAL_ERROR "Pinned PMP cap-removal condition missing")
endif()
string(REPLACE "${old}" "if (!elocked_[e] && mesh_.is_flip_ok(e))" hole_code "${hole_code}")
# Retry the pinned triangulation without fairing only if its first surface intersects.
string(REPLACE "refine();            // refine filled-in edges"
  "if (aifix_refine_patch) refine();" hole_code "${hole_code}")
file(WRITE ${CMAKE_CURRENT_BINARY_DIR}/locked_fill.cpp "extern bool aifix_refine_patch;\n${hole_code}")
add_executable(aifix-pmp-fill fill.cpp ${CMAKE_CURRENT_BINARY_DIR}/locked_fill.cpp
  ${src}/pmp/surface_mesh.cpp ${src}/pmp/algorithms/normals.cpp
  ${src}/pmp/algorithms/fairing.cpp ${src}/pmp/algorithms/laplace.cpp
  ${src}/pmp/algorithms/numerics.cpp)
target_compile_features(aifix-pmp-fill PRIVATE cxx_std_20)
target_compile_definitions(aifix-pmp-fill PRIVATE PMP_SCALAR_TYPE_64 EIGEN_MPL2_ONLY)
target_include_directories(aifix-pmp-fill PRIVATE ${src} ${eigen})
install(TARGETS aifix-pmp-fill RUNTIME DESTINATION bin)
install(FILES ${pmp_src_SOURCE_DIR}/LICENSE.txt DESTINATION share/aifix-pmp/PMP)
install(FILES ${eigen}/COPYING.MPL2 ${eigen}/COPYING.APACHE ${eigen}/COPYING.BSD
  ${eigen}/COPYING.MINPACK ${eigen}/COPYING.README ${eigen}/LICENSE
  DESTINATION share/aifix-pmp/Eigen)
