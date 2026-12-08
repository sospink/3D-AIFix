"""Evaluate a frozen patch against withheld surfaces; all distances in millimetres.

Use OBJ (mm) for the worker patch and GLB (metres) for withheld ground truth.
Samples are area-weighted and distances use exact closest points on triangles.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import trimesh
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree, distance


def components(path):
    m = trimesh.load(path, force='mesh', process=False)
    vertices, inverse = np.unique(m.vertices, axis=0, return_inverse=True)
    faces = inverse[m.faces]
    faces = faces[np.all(faces != np.roll(faces, 1, axis=1), axis=1)]
    m = trimesh.Trimesh(vertices*(1000 if path.suffix.lower()=='.glb' else 1), faces, process=False)
    return list(m.split(only_watertight=False, repair=False))


def sample_surface(mesh, count, rng):
    triangles = mesh.triangles[rng.choice(len(mesh.faces), count, p=mesh.area_faces/mesh.area)]
    u, v = rng.random((2,count,1))
    a = np.sqrt(u)
    return (1-a)*triangles[:,0]+a*(1-v)*triangles[:,1]+a*v*triangles[:,2]


def surface_distance(points, mesh):
    # Each triangle lies in a sphere about its centroid. An initial nearest-centroid
    # triangle bounds the answer; a radius query then includes every possible nearer triangle.
    tri=mesh.triangles; centers=tri.mean(axis=1); tree=cKDTree(centers)
    radii=np.linalg.norm(tri-centers[:,None],axis=2).max(axis=1)
    _,nearest=tree.query(points); upper=np.linalg.norm(trimesh.triangles.closest_point(tri[nearest],points)-points,axis=1)
    result=[]
    for start in range(0,len(points),64):
        batch=points[start:start+64];bounds=upper[start:start+len(batch)]
        choices=tree.query_ball_point(batch,bounds+radii.max()+1e-9)
        sizes=np.asarray([len(x) for x in choices]); candidates=np.concatenate(choices).astype(int)
        rows=np.repeat(np.arange(len(batch)),sizes)
        keep=np.linalg.norm(centers[candidates]-batch[rows],axis=1)<=bounds[rows]+radii[candidates]+1e-9
        ids=candidates[keep];rows=rows[keep]; reference=batch[rows]
        closest=trimesh.triangles.closest_point(tri[ids],reference)
        best=bounds.copy();np.minimum.at(best,rows,np.linalg.norm(closest-reference,axis=1));result.append(best)
    return np.concatenate(result)


def evaluate(patch, truth, count):
    actual,expected=components(patch),components(truth)
    if not actual or len(actual)!=len(expected): raise ValueError('Patch component counts differ')
    # Pair by geometric position, independent of input face order.
    rows,cols=linear_sum_assignment(distance.cdist([m.centroid for m in actual],[m.centroid for m in expected]))
    result=[];rng=np.random.default_rng(4108)
    for i,j in zip(rows,cols):
        a,b=actual[i],expected[j];forward=surface_distance(sample_surface(a,count,rng),b);reverse=surface_distance(sample_surface(b,count,rng),a)
        def stats(values):return {'medianMm':float(np.median(values)), 'p95Mm':float(np.quantile(values,.95)), 'sampleMaxMm':float(values.max())}
        result.append({'withheldCenterMm':b.centroid.tolist(),'patchFaces':len(a.faces),'withheldFaces':len(b.faces),'patchToWithheld':stats(forward),'withheldToPatch':stats(reverse)})
    return {'patchSHA256':hashlib.sha256(patch.read_bytes()).hexdigest(),'withheldSHA256':hashlib.sha256(truth.read_bytes()).hexdigest(),'samplesPerDirectionPerComponent':count,'seed':4108,'holes':result}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('patch',type=Path);p.add_argument('truth',type=Path);p.add_argument('--samples',type=int,default=4096);p.add_argument('--out',type=Path,required=True);a=p.parse_args();a.out.write_text(json.dumps(evaluate(a.patch,a.truth,a.samples),indent=2))
