#include "pmp/algorithms/hole_filling.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <vector>

bool aifix_refine_patch = true;
namespace {
void require(bool condition, const char* error) {
    if (!condition) throw std::runtime_error(error);
}

int read_int(int lower, int upper) {
    int n;
    require(bool(std::cin >> n) && n >= lower && n <= upper, "invalid input index or count");
    return n;
}

void fill() {
    const int nv = read_int(3, 90000), nf = read_int(1, 30000), nr = read_int(3, 512);
    aifix_refine_patch = read_int(0, 1) != 0;
    pmp::SurfaceMesh mesh;
    auto source_id = mesh.add_vertex_property<int>("v:original", -1);
    auto source_face = mesh.add_face_property<int>("f:original", -1);
    std::vector<pmp::Point> positions(nv);
    std::vector<std::array<int, 3>> observed(nf);
    for (int i = 0; i < nv; ++i) {
        for (int k = 0; k < 3; ++k)
            require(bool(std::cin >> positions[i][k]) && std::isfinite(positions[i][k]), "invalid coordinate");
        source_id[mesh.add_vertex(positions[i])] = i;
    }
    for (int i = 0; i < nf; ++i) {
        auto& tri = observed[i];
        for (auto& k : tri) k = read_int(0, nv - 1);
        const auto face = mesh.add_triangle(pmp::Vertex(tri[0]), pmp::Vertex(tri[1]), pmp::Vertex(tri[2]));
        require(face.is_valid(), "invalid collar face");
        source_face[face] = i;
    }
    std::vector<int> ring(nr);
    for (auto& v : ring) v = read_int(0, nv - 1);
    // Python supplies the direction of the observed triangles. The empty side is opposite.
    auto edge = mesh.find_halfedge(pmp::Vertex(ring[1]), pmp::Vertex(ring[0]));
    require(edge.is_valid() && mesh.is_boundary(edge), "target ring absent");
    auto cursor = edge;
    for (int i = 0; i < nr; ++i) {
        require(mesh.to_vertex(cursor).idx() == unsigned(ring[(nr - i) % nr]), "target ring mismatch");
        cursor = mesh.next_halfedge(cursor);
    }
    require(cursor == edge, "incomplete target ring");
    pmp::fill_hole(mesh, edge);
    // PMP compacts handles during remeshing. Properties travel with original vertices/faces.
    std::vector<pmp::Point> added;
    int retained = 0;
    for (auto v : mesh.vertices()) {
        if (source_id[v] >= 0) {
            require(mesh.position(v) == positions[source_id[v]], "observed vertex moved");
            ++retained;
        } else {
            source_id[v] = nv + int(added.size());
            added.push_back(mesh.position(v));
        }
    }
    require(retained == nv && added.size() <= 7500, "vertex budget or preservation failure");
    std::vector<std::array<int, 3>> patch;
    int unchanged_faces = 0;
    for (auto f : mesh.faces()) {
        std::array<int, 3> tri{};
        size_t n = 0;
        for (auto v : mesh.vertices(f)) {
            require(n < 3, "nontriangular output");
            tri[n++] = source_id[v];
        }
        require(n == 3, "nontriangular output");
        if (source_face[f] < 0) {
            patch.push_back(tri);
        } else {
            auto ref = observed[source_face[f]];
            for (int j = 0; j < 2 && ref[0] != tri[0]; ++j) std::rotate(ref.begin(), ref.begin()+1, ref.end());
            require(tri == ref, "observed triangle changed");
            ++unchanged_faces;
        }
    }
    require(unchanged_faces == nf && !patch.empty() && patch.size() <= 15512, "patch budget or preservation failure");
    std::cout << added.size() << ' ' << patch.size() << '\n' << std::setprecision(17);
    for (auto p : added) std::cout << p[0] << ' ' << p[1] << ' ' << p[2] << '\n';
    for (auto f : patch) std::cout << f[0] << ' ' << f[1] << ' ' << f[2] << '\n';
}
}

int main() {
    try {
        fill();
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
